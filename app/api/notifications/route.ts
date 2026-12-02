import { markNotificationRead, unreadCount } from '../../../lib/coordination';
import { formRedirect, privateJson, sameOrigin } from '../../../lib/forms';
import { activeAccount } from '../../../lib/session';

export async function GET() {
  const account = await activeAccount();
  return account ? privateJson({ unread: unreadCount(account) }) : privateJson({ error: 'Sign in required.' }, 401);
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return privateJson({ error: 'Cross-origin submission.' }, 403);
  const account = await activeAccount();
  if (!account) return formRedirect('/sign-in');
  const id = Number((await request.formData()).get('id'));
  if (!Number.isSafeInteger(id) || id <= 0 || !markNotificationRead(account, id)) {
    return privateJson({ error: 'Notification unavailable.' }, 404);
  }
  return formRedirect('/notifications');
}
