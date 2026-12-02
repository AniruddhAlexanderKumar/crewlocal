import { readMessages, sendMessage } from '../../../../../lib/coordination';
import { privateJson, sameOrigin } from '../../../../../lib/forms';
import { activeAccount } from '../../../../../lib/session';

type Route = { params: Promise<{ id: string }> };

function positiveId(value: string | null) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(request: Request, { params }: Route) {
  const account = await activeAccount();
  const job = positiveId((await params).id);
  if (!account || !job) return privateJson({ error: 'Room unavailable.' }, 404);
  const query = new URL(request.url).searchParams;
  const before = positiveId(query.get('before'));
  const after = query.get('after') === '0' ? 0 : positiveId(query.get('after'));
  if ((query.has('before') && !before) || (query.has('after') && after === null) || (before !== null && after !== null)) {
    return privateJson({ error: 'Invalid message cursor.' }, 400);
  }
  const page = readMessages(account, job, before, after);
  return page ? privateJson(page) : privateJson({ error: 'Room unavailable.' }, 404);
}

export async function POST(request: Request, { params }: Route) {
  if (!sameOrigin(request)) return privateJson({ error: 'Cross-origin submission.' }, 403);
  const account = await activeAccount();
  const job = positiveId((await params).id);
  if (!account || !job) return privateJson({ error: 'Room unavailable.' }, 404);
  const body: unknown = await request.json().catch(() => null);
  const result = sendMessage(account, job, body);
  return privateJson(result.error ? { error: result.error } : { sent: true }, result.status);
}
