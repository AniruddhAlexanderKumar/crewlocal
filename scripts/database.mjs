import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, chmodSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { db, hostedDatabase, migrateHostedDatabase } from '../lib/database.mjs';
import { validatePilotRuntime } from '../lib/pilot-runtime.mjs';

function snapshotCheck(database) {
  if (database.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw new Error('The SQLite integrity check failed.');
}

async function copySnapshot(source, destination) {
  if (!statSync(source).isFile()) throw new Error('The source must be an existing SQLite file.');
  if ([destination, destination + '-wal', destination + '-shm'].some(existsSync)) {
    throw new Error('Choose a new destination path with no SQLite sidecar files.');
  }
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(join(dirname(destination), '.crewlocal-snapshot-'));
  try {
    const file = join(staging, 'snapshot.sqlite');
    const input = new DatabaseSync(source, { readOnly: true });
    try {
      input.exec('PRAGMA busy_timeout = 5000');
      if (!input.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'jobs'").get()) {
        throw new Error('The source is missing the CrewLocal jobs table.');
      }
      await backup(input, file, { rate: 64 });
    } finally {
      input.close();
    }
    const output = new DatabaseSync(file);
    try {
      output.exec('PRAGMA journal_mode = DELETE');
      snapshotCheck(output);
    } finally {
      output.close();
    }
    chmodSync(file, 0o600);
    linkSync(file, destination);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

try {
  const [action, first, second, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error('Usage: migrate [--pilot], migrate-hosted, backup DESTINATION, or restore SNAPSHOT NEW_DATABASE');
  if (action === 'migrate-hosted' && !first && !second) {
    migrateHostedDatabase();
    console.log('Hosted migrations applied.');
  } else if (action === 'migrate' && (!first || first === '--pilot') && !second) {
    if (first === '--pilot') validatePilotRuntime();
    if (hostedDatabase()) throw new Error('Use migrate-hosted for remote storage.');
    const connection = db();
    try { snapshotCheck(connection); } finally { connection.close(); }
    console.log('SQLite migrations and integrity check passed.');
  } else if (action === 'backup' && first && !second) {
    await copySnapshot(resolve(process.env.CREWLOCAL_DB || 'data/crewlocal.sqlite'), resolve(first));
    console.log('Consistent SQLite backup created.');
  } else if (action === 'restore' && first && second) {
    await copySnapshot(resolve(first), resolve(second));
    console.log('SQLite snapshot restored to a new database.');
  } else {
    throw new Error('Usage: migrate [--pilot], migrate-hosted, backup DESTINATION, or restore SNAPSHOT NEW_DATABASE');
  }
} catch (error) {
  console.error(error instanceof Error && !('code' in error) ? error.message : 'Database operation failed. Check files, permissions, free space, and the SQLite lock.');
  process.exitCode = 1;
}
