import { db } from './database.mjs';

export function transaction<T>(action: () => T, mode: 'write' | 'read' = 'write') {
  const connection = db();
  connection.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const result = action();
    connection.exec('COMMIT');
    return result;
  } catch (error) {
    connection.exec('ROLLBACK');
    throw error;
  }
}
