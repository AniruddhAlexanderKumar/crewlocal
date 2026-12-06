import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import Libsql from 'libsql';

const [snapshot] = process.argv.slice(2);
const url = process.env.CREWLOCAL_DATABASE_URL;
const token = process.env.CREWLOCAL_DATABASE_TOKEN;
const tableNames = connection => connection.prepare(
  "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'libsql_%' ORDER BY name"
).all().map(row => row.name);
const digest = (connection, table) => {
  const name = '"' + table.replaceAll('"', '""') + '"';
  const rows = connection.prepare('SELECT * FROM ' + name).all();
  const hash = createHash('sha256');
  for (const row of rows.map(row => JSON.stringify(Object.entries(row).sort())).sort()) hash.update(row + '\n');
  return hash.digest('hex');
};

try {
  if (!snapshot || process.argv.length !== 3 || !url || !statSync(snapshot).isFile()) {
    throw new Error('Supply a migrated SQLite snapshot and a hosted database URL.');
  }
  const source = new DatabaseSync(snapshot, { readOnly: true });
  const target = new Libsql(url, { authToken: token });
  try {
    target.exec('BEGIN');
    const tables = tableNames(source);
    if (!tables.includes('crewlocal_schema') || tables.join() !== tableNames(target).join() ||
      target.prepare('PRAGMA foreign_key_check').all().length ||
      source.prepare('PRAGMA foreign_key_check').all().length ||
      tables.some(table => digest(source, table) !== digest(target, table))) {
      throw new Error('The copy differs from the snapshot or has invalid foreign keys.');
    }
    target.exec('COMMIT');
    console.log('Hosted copy matches the SQLite snapshot across ' + tables.length + ' tables.');
  } finally {
    target.close();
    source.close();
  }
} catch {
  console.error('Copy validation failed. Confirm the migrated snapshot, hosted credentials, and matching rows before switching traffic.');
  process.exitCode = 1;
}
