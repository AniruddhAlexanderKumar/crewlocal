import { db, schemaReady } from '../../../lib/database.mjs';
import { hostedSetupRequired } from '../../../lib/pilot-runtime.mjs';
import { privateJson } from '../../../lib/forms';

export const dynamic = 'force-dynamic';

export function GET() {
  if (hostedSetupRequired()) return privateJson({ status: 'setup_required' }, 503);
  try {
    const connection = db();
    const schema = connection.prepare(`SELECT COUNT(*) AS count FROM sqlite_schema
      WHERE type = 'table' AND name IN ('user','session','account','verification','jobs','job_submissions','rooms','worker_profiles',
        'shifts','requirements','applications','room_messages','attendance_events','shift_closures',
        'shift_cancellations','cancellation_requests','job_issues','notifications','settlements',
        'settlement_lines','settlement_adjustments','settlement_payments')`).get();
    if (schema?.count === 22 && schemaReady(connection)) return privateJson({ status: 'ok', operatorExists: !!connection.prepare("SELECT 1 FROM user WHERE role = 'Operator' LIMIT 1").get() });
  } catch {
    // Keep storage paths, SQLite errors, and user data out of this public response.
  }
  return privateJson({ status: 'unavailable' }, 503);
}
