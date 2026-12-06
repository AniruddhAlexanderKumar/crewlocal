import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const seed = [
  [1, 'customer', 'Unload a delivery truck', 'Help unload cartons and move them into the stockroom.', 'Bistupur', '09:00', '12:00', 1, 60000, ''],
  [2, 'customer', 'Community event setup', 'Set up chairs, tables, and signage before the community event.', 'Sakchi', '08:00', '14:00', 3, 85000, 'Meet at the main gate 15 minutes before the shift.'],
  [3, 'customer', 'Stockroom inventory check', 'Count and label incoming stock in the warehouse.', 'Adityapur', '10:00', '15:00', 2, 75000, 'Report to the warehouse reception desk.'],
];
const originalApplications = [
  '2/worker-1/confirmed', '2/worker-2/interested', '3/worker-1/confirmed', '3/worker-3/confirmed',
];

function review(db, migrated) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(row => row.name);
  if (!tables.includes('seed') || !db.prepare('SELECT 1 FROM seed WHERE id = 1').get()) {
    return 'No matching legacy seed marker.';
  }
  if (tables.includes('user') && db.prepare("SELECT 1 FROM user WHERE id IN ('customer','worker-1','worker-2','worker-3')").get()) {
    return 'A registered account uses an original demo ID.';
  }
  const jobs = db.prepare('SELECT id, owner, title, description, area, starts, ends, needed, pay, instructions FROM jobs WHERE id IN (1,2,3) ORDER BY id').all();
  if (!jobs.length) return 'No original seed jobs found.';
  const first = jobs[0].starts.slice(0, 10);
  const baseline = new Date(first + 'T00:00:00Z');
  if (!Number.isFinite(+baseline) || baseline.toISOString().slice(0, 10) !== first ||
      !isDeepStrictEqual(jobs.map(Object.values), seed.map((row, index) => {
        const [id, owner, title, description, area, start, end, needed, pay, instructions] = row;
        const date = new Date(+baseline + index * 2 * 86_400_000).toISOString().slice(0, 10);
        return [id, owner, title, description, area, date + 'T' + start, date + 'T' + end, needed, pay, instructions];
      }))) {
    return 'The seed job fields or date pattern differ from the original.';
  }
  if (migrated) {
    const staffing = db.prepare(`SELECT shifts.job, shifts.name AS shift, shifts.starts, shifts.ends,
      requirements.name AS role, requirements.needed, requirements.pay, requirements.skills
      FROM shifts LEFT JOIN requirements ON requirements.shift = shifts.id WHERE shifts.job IN (1,2,3)
      ORDER BY shifts.job`).all();
    const expected = jobs.map(job => [job.id, 'Shift', job.starts, job.ends, 'Crew member', job.needed, job.pay, '']);
    if (!isDeepStrictEqual(staffing.map(Object.values), expected)) return 'The migrated staffing differs from the original.';
  }
  const applications = db.prepare(migrated
    ? `SELECT shifts.job, worker, status FROM applications JOIN requirements ON requirements.id = applications.requirement
        JOIN shifts ON shifts.id = requirements.shift WHERE shifts.job IN (1,2,3) ORDER BY shifts.job, worker`
    : 'SELECT job, worker, status FROM applications WHERE job IN (1,2,3) ORDER BY job, worker').all();
  const rooms = db.prepare('SELECT job FROM rooms WHERE job IN (1,2,3) ORDER BY job').all();
  if (!isDeepStrictEqual(applications.map(row => Object.values(row).join('/')), originalApplications) ||
      !isDeepStrictEqual(rooms.map(row => row.job), [3])) {
    return 'Applications, offers, confirmations, or room records have changed.';
  }
  const known = migrated ? ['applications', 'rooms', 'shifts', 'requirements'] : ['applications', 'rooms'];
  if (migrated && tables.includes('attendance_events')) {
    if (db.prepare(`SELECT 1 FROM attendance_events JOIN requirements ON requirements.id = attendance_events.requirement
      JOIN shifts ON shifts.id = requirements.shift WHERE shifts.job IN (1,2,3)`).get()) return 'Attendance records exist.';
    known.push('attendance_events');
  }
  if (migrated && tables.includes('shift_closures')) {
    if (db.prepare('SELECT 1 FROM shift_closures JOIN shifts ON shifts.id = shift_closures.shift WHERE shifts.job IN (1,2,3)').get()) {
      return 'Shift closeout records exist.';
    }
    known.push('shift_closures');
  }
  for (const table of ['notifications', 'room_messages', 'settlements', 'settlement_lines', 'settlement_adjustments', 'settlement_payments', 'job_submissions']) {
    if (tables.includes(table)) {
      if (db.prepare(`SELECT 1 FROM ${table} WHERE job IN (1,2,3)`).get()) return 'Coordination records exist.';
      known.push(table);
    }
  }
  for (const table of ['job_issues', 'cancellation_requests']) {
    if (tables.includes(table)) {
      if (db.prepare(`SELECT 1 FROM ${table} WHERE job IN (1,2,3)`).get()) return 'Pilot records exist.';
      known.push(table);
    }
  }
  if (migrated && tables.includes('shift_cancellations')) {
    if (db.prepare('SELECT 1 FROM shift_cancellations JOIN shifts ON shifts.id = shift_cancellations.shift WHERE shifts.job IN (1,2,3)').get()) {
      return 'Shift cancellation records exist.';
    }
    known.push('shift_cancellations');
  }
  const protectedTables = ['jobs', ...known];
  const unrelatedDependency = tables.filter(table => !known.includes(table)).some(table =>
    db.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(?)').all(table)
      .some(({ parent }) => protectedTables.includes(parent.toLowerCase())),
  );
  if (unrelatedDependency || db.prepare("SELECT tbl_name FROM sqlite_schema WHERE type = 'trigger'").all().some(row => protectedTables.includes(row.tbl_name))) {
    return 'Extra database dependencies require manual review.';
  }
}

function main() {
  const [option, ...extra] = process.argv.slice(2);
  if (extra.length || (option && option !== '--apply' && option !== '--dry-run')) {
    throw new Error('Use --dry-run (default) or --apply.');
  }
  const apply = option === '--apply';
  const path = process.env.CREWLOCAL_DB || 'data/crewlocal.sqlite';
  if (!existsSync(path)) {
    console.log('Database not found. No changes made.');
    return;
  }
  const db = new DatabaseSync(path, { readOnly: !apply, enableForeignKeyConstraints: true });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(apply ? 'BEGIN IMMEDIATE' : 'BEGIN');
    const migrated = db.prepare('PRAGMA table_info(applications)').all().some(column => column.name === 'requirement');
    const reason = review(db, migrated);
    if (reason) {
      console.log(reason + ' No changes made.');
      return;
    }
    if (!apply) {
      console.log('Dry run: would remove seed jobs 1, 2, 3, their four original applications, and job 3’s original room. No changes made.');
      return;
    }
    db.exec('DELETE FROM rooms WHERE job = 3');
    if (migrated) {
      db.exec(`DELETE FROM applications WHERE requirement IN (
        SELECT requirements.id FROM requirements JOIN shifts ON shifts.id = requirements.shift WHERE shifts.job IN (1,2,3)
      );
      DELETE FROM requirements WHERE shift IN (SELECT id FROM shifts WHERE job IN (1,2,3));
      DELETE FROM shifts WHERE job IN (1,2,3);`);
    } else {
      db.exec('DELETE FROM applications WHERE job IN (2,3)');
    }
    db.exec('DELETE FROM jobs WHERE id IN (1,2,3); COMMIT;');
    console.log('Removed three unchanged seed jobs, four original applications, and one room.');
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
