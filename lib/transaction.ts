import { inDatabaseTransaction } from './database.mjs';

export function transaction<T>(action: () => T, mode: 'write' | 'read' = 'write'): T {
  return inDatabaseTransaction(action, mode);
}
