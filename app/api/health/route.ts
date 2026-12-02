import { db } from '../../../lib/database.mjs';
import { privateJson } from '../../../lib/forms';

export const dynamic = 'force-dynamic';

export function GET() {
  if (process.env.CREWLOCAL_VERCEL_MODE === '1') return privateJson({ status: 'setup_required' }, 503);
  try {
    const connection = db();
    const schema = connection.prepare(`SELECT COUNT(*) AS count FROM sqlite_schema
      WHERE type = 'table' AND name IN ('jobs','rooms','settlements','job_issues','user')`).get();
    if (schema?.count === 5) return privateJson({ status: 'ok' });
  } catch {
    // Keep storage paths, SQLite errors, and user data out of this public response.
  }
  return privateJson({ status: 'unavailable' }, 503);
}
