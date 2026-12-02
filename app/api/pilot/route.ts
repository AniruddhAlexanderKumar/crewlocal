import { activeAccount } from '../../../lib/session';
import { formRedirect, sameOrigin } from '../../../lib/forms';
import { performPilot, pilotError } from '../../../lib/pilot';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response('Cross-origin submission', { status: 403 });
  const account = await activeAccount();
  if (!account) return formRedirect('/sign-in');
  const form = await request.formData();
  const action = form.get('action');
  const destination = account.role === 'Operator' ? '/pilot' : action === 'request-cancellation' ? '/' : '/issues';
  if ((action === 'resolve-issue' || action === 'review' || action === 'cancel-shifts' || action === 'dismiss-cancellation') && account.role !== 'Operator') {
    return new Response('Operator access required', { status: 403 });
  }
  try {
    performPilot(account, form);
    return formRedirect(destination);
  } catch (error) {
    return formRedirect(destination + '?error=' + encodeURIComponent(pilotError(error)));
  }
}
