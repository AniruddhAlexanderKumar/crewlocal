import { migratePilot } from './pilot-schema.mjs';
import { migrateSettlements } from './settlement-schema.mjs';
import Libsql from 'libsql';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const databasePath = () => process.env.CREWLOCAL_DB || 'data/crewlocal.sqlite';

export const hostedDatabase = () => !!process.env.CREWLOCAL_DATABASE_URL;

function connect() {
  if (hostedDatabase()) return new Libsql(process.env.CREWLOCAL_DATABASE_URL, {
    authToken: process.env.CREWLOCAL_DATABASE_TOKEN,
  });
  const connection = new DatabaseSync(databasePath());
  connection.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  return connection;
}

let database;
let bookingTransaction;

function useRemoteConnection(action) {
  const connection = connect();
  try { return action(connection); } finally { connection.close(); }
}

const remoteQueries = {
  prepare(sql) {
    return {
      get: (...args) => useRemoteConnection(connection => connection.prepare(sql).get(...args)),
      all: (...args) => useRemoteConnection(connection => connection.prepare(sql).all(...args)),
      run: (...args) => useRemoteConnection(connection => connection.prepare(sql).run(...args)),
    };
  },
};

export function db() {
  if (hostedDatabase()) return bookingTransaction ?? remoteQueries;
  if (database) return database;
  mkdirSync(dirname(databasePath()), { recursive: true, mode: 0o700 });
  const connection = connect();
  try {
    migrateDatabase(connection);
    database = connection;
    return connection;
  } catch (error) {
    connection.close();
    throw error;
  }
}

export function inDatabaseTransaction(action, mode) {
  const run = connection => {
    connection.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN');
    bookingTransaction = connection;
    try {
      const result = action();
      connection.exec('COMMIT');
      return result;
    } catch (error) {
      if (connection.isTransaction || connection.inTransaction) connection.exec('ROLLBACK');
      throw error;
    } finally {
      bookingTransaction = undefined;
    }
  };
  // Hrana can expire an idle stream. A fresh connection owns the complete synchronous transaction.
  return hostedDatabase() ? useRemoteConnection(run) : run(db());
}

export function schemaReady(connection) {
  return connection.prepare('SELECT version FROM crewlocal_schema WHERE version = 1').get()?.version === 1;
}

export function migrateHostedDatabase() {
  if (!hostedDatabase()) throw new Error('Set CREWLOCAL_DATABASE_URL before migrating the hosted database.');
  const connection = connect();
  try { migrateDatabase(connection); } finally { connection.close(); }
}

function migrateDatabase(connection) {
  if (!hostedDatabase()) connection.exec('PRAGMA journal_mode = WAL');
  connection.exec('BEGIN IMMEDIATE');
  try {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS user (
        id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL, email TEXT COLLATE NOCASE NOT NULL UNIQUE,
        emailVerified INTEGER NOT NULL, image TEXT, createdAt DATE NOT NULL, updatedAt DATE NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('Customer','Worker','Operator'))
      );
      CREATE TABLE IF NOT EXISTS session (
        id TEXT NOT NULL PRIMARY KEY, expiresAt DATE NOT NULL, token TEXT NOT NULL UNIQUE,
        createdAt DATE NOT NULL, updatedAt DATE NOT NULL, ipAddress TEXT, userAgent TEXT,
        userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS account (
        id TEXT NOT NULL PRIMARY KEY, accountId TEXT NOT NULL, providerId TEXT NOT NULL,
        userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
        accessToken TEXT, refreshToken TEXT, idToken TEXT, accessTokenExpiresAt DATE,
        refreshTokenExpiresAt DATE, scope TEXT, password TEXT, createdAt DATE NOT NULL, updatedAt DATE NOT NULL
      );
      CREATE TABLE IF NOT EXISTS verification (
        id TEXT NOT NULL PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL,
        expiresAt DATE NOT NULL, createdAt DATE NOT NULL, updatedAt DATE NOT NULL
      );
      CREATE INDEX IF NOT EXISTS session_userId_idx ON session(userId);
      CREATE INDEX IF NOT EXISTS account_userId_idx ON account(userId);
      CREATE INDEX IF NOT EXISTS verification_identifier_idx ON verification(identifier);
      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES user(id), title TEXT NOT NULL,
        description TEXT NOT NULL, area TEXT NOT NULL, starts TEXT NOT NULL,
        ends TEXT NOT NULL, needed INTEGER NOT NULL CHECK (needed > 0),
        pay INTEGER NOT NULL CHECK (pay > 0), instructions TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS rooms (job INTEGER PRIMARY KEY REFERENCES jobs(id));
      CREATE TABLE IF NOT EXISTS worker_profiles (
        worker TEXT NOT NULL PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL, work_area TEXT NOT NULL,
        categories TEXT NOT NULL DEFAULT '[]', skills TEXT NOT NULL DEFAULT '',
        experience TEXT NOT NULL DEFAULT ''
      );
    `);
    const columns = new Set(connection.prepare('PRAGMA table_info(jobs)').all().map(row => row.name));
    if (!columns.has('category')) connection.exec("ALTER TABLE jobs ADD COLUMN category TEXT NOT NULL DEFAULT 'Other'");
    if (!columns.has('skill_requirements')) connection.exec("ALTER TABLE jobs ADD COLUMN skill_requirements TEXT NOT NULL DEFAULT ''");
    if (!columns.has('address')) connection.exec("ALTER TABLE jobs ADD COLUMN address TEXT NOT NULL DEFAULT ''");
    if (!columns.has('operator_fee')) connection.exec('ALTER TABLE jobs ADD COLUMN operator_fee INTEGER NOT NULL DEFAULT 0 CHECK (operator_fee >= 0)');
    if (!columns.has('review_status')) {
      connection.exec("ALTER TABLE jobs ADD COLUMN review_status TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('pending','approved','changes','declined'))");
      connection.exec("ALTER TABLE jobs ADD COLUMN review_reason TEXT; ALTER TABLE jobs ADD COLUMN review_version INTEGER NOT NULL DEFAULT 0");
    }
    connection.exec(`CREATE TABLE IF NOT EXISTS job_submissions (
      owner TEXT NOT NULL REFERENCES user(id), token TEXT NOT NULL,
      job INTEGER NOT NULL REFERENCES jobs(id), PRIMARY KEY (owner, token)
    )`);
    migrateStaffing(connection);
    connection.exec(`
      CREATE TABLE IF NOT EXISTS room_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job INTEGER NOT NULL REFERENCES rooms(job),
        sender TEXT NOT NULL REFERENCES user(id),
        senderName TEXT NOT NULL, senderRole TEXT NOT NULL,
        requestKey TEXT NOT NULL,
        body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
        sentAt TEXT NOT NULL,
        UNIQUE (job, sender, requestKey)
      );
      CREATE INDEX IF NOT EXISTS room_message_page_idx ON room_messages(job, id);
      CREATE TABLE IF NOT EXISTS attendance_events (
        id INTEGER PRIMARY KEY,
        requirement INTEGER NOT NULL, worker TEXT NOT NULL,
        action TEXT NOT NULL CHECK (action IN ('check-in','check-out','no-show','correct')),
        status TEXT NOT NULL CHECK (status IN ('pending','checked_in','checked_out','no_show')),
        checkedIn TEXT, checkedOut TEXT, noShowAt TEXT,
        previous TEXT NOT NULL, reason TEXT,
        recordedBy TEXT NOT NULL REFERENCES user(id), recordedAt TEXT NOT NULL,
        FOREIGN KEY (requirement, worker) REFERENCES applications(requirement, worker)
      );
      CREATE INDEX IF NOT EXISTS attendance_assignment_idx ON attendance_events(requirement, worker, id);
      CREATE VIEW IF NOT EXISTS latest_attendance AS
        SELECT event.* FROM attendance_events AS event
        WHERE NOT EXISTS (
          SELECT 1 FROM attendance_events AS newer WHERE newer.requirement = event.requirement
            AND newer.worker = event.worker AND newer.id > event.id
        );
      CREATE TABLE IF NOT EXISTS shift_closures (
        shift INTEGER PRIMARY KEY REFERENCES shifts(id),
        closedBy TEXT NOT NULL REFERENCES user(id), closedAt TEXT NOT NULL
      );
    `);
    migratePilot(connection);
    migrateSettlements(connection);
    connection.exec(`CREATE TABLE IF NOT EXISTS crewlocal_schema (version INTEGER PRIMARY KEY);
      INSERT OR IGNORE INTO crewlocal_schema (version) VALUES (1);`);
    const userColumns = connection.prepare('PRAGMA table_info(user)').all();
    if (!userColumns.some(column => column.name === 'phoneNumber')) {
      connection.exec('ALTER TABLE user ADD COLUMN phoneNumber TEXT; ALTER TABLE user ADD COLUMN phoneNumberVerified INTEGER NOT NULL DEFAULT 0;');
    }
    connection.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS user_phone_number_idx ON user(phoneNumber);
      CREATE TRIGGER IF NOT EXISTS user_phone_number_preserve
      BEFORE UPDATE OF phoneNumber ON user
      WHEN OLD.phoneNumber IS NOT NULL AND NEW.phoneNumber IS NOT OLD.phoneNumber
      BEGIN SELECT RAISE(ABORT, 'Phone number already linked'); END;
      CREATE TABLE IF NOT EXISTS phone_rate_limits (key TEXT PRIMARY KEY, expires INTEGER NOT NULL, count INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS phone_rate_limits_expiry_idx ON phone_rate_limits(expires);
      INSERT OR IGNORE INTO crewlocal_schema (version) VALUES (2);
    `);
    connection.exec('COMMIT');
  } catch (error) {
    if (connection.isTransaction || connection.inTransaction) connection.exec('ROLLBACK');
    throw error;
  }
}

function migrateStaffing(connection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES jobs(id),
      name TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shifts_job_idx ON shifts(job);
    CREATE TABLE IF NOT EXISTS requirements (
      id INTEGER PRIMARY KEY, shift INTEGER NOT NULL REFERENCES shifts(id), name TEXT NOT NULL,
      needed INTEGER NOT NULL CHECK (needed > 0), pay INTEGER NOT NULL CHECK (pay > 0),
      skills TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS requirements_shift_idx ON requirements(shift);
  `);
  const columns = connection.prepare('PRAGMA table_info(applications)').all();
  const legacy = columns.some(column => column.name === 'job');
  const previousStaffing = !legacy && columns.length > 0 && !columns.some(column => column.name === 'withdrawn_at');
  if (legacy) {
    connection.exec(`
      INSERT INTO shifts (job, name, starts, ends) SELECT id, 'Shift', starts, ends FROM jobs;
      INSERT INTO requirements (shift, name, needed, pay, skills)
        SELECT shifts.id, 'Crew member', jobs.needed, jobs.pay, jobs.skill_requirements
        FROM shifts JOIN jobs ON jobs.id = shifts.job;
    `);
  }
  if (legacy || previousStaffing) connection.exec('ALTER TABLE applications RENAME TO legacy_applications');
  connection.exec(`
    CREATE TABLE IF NOT EXISTS applications (
      requirement INTEGER NOT NULL REFERENCES requirements(id),
      worker TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('interested','offered','confirmed','declined','withdrawn')),
      withdrawn_at TEXT,
      CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)),
      PRIMARY KEY (requirement, worker)
    );
  `);
  if (legacy) {
    connection.exec(`
      INSERT INTO applications (requirement, worker, status)
        SELECT requirements.id, legacy_applications.worker, legacy_applications.status
        FROM legacy_applications JOIN shifts ON shifts.job = legacy_applications.job
        JOIN requirements ON requirements.shift = shifts.id;
    `);
  } else if (previousStaffing) {
    connection.exec(`INSERT INTO applications (requirement, worker, status)
      SELECT requirement, worker, status FROM legacy_applications`);
  }
  if (legacy || previousStaffing) connection.exec('DROP TABLE legacy_applications');
  connection.exec('CREATE INDEX IF NOT EXISTS applications_worker_idx ON applications(worker, status)');
}

export function openAuthDatabase() {
  db();
  // Keep Better Auth's asynchronous transactions off the booking connection.
  return connect();
}
