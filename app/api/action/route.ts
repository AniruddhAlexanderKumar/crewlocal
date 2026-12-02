import { isAttendanceAction } from '../../../lib/attendance';
import { actionError, perform } from '../../../lib/db';
import { activeAccount } from '../../../lib/session';
import { formRedirect, sameOrigin } from '../../../lib/forms';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response('Cross-origin submission', { status: 403 });
  const account = await activeAccount();
  if (!account) return formRedirect('/sign-in');
  const form = await request.formData();
  const action = form.get('action');
  const assignmentAction = action === 'confirm' || action === 'decline' || action === 'withdraw';
  const job = Number(form.get('job'));
  const attendanceDestination = isAttendanceAction(action) && Number.isSafeInteger(job) && job > 0
    ? '/attendance/' + job : null;
  try {
    perform(account, form);
    if (attendanceDestination) return formRedirect(attendanceDestination);
    if (action === 'profile') return formRedirect('/profile?saved=1');
    if (action === 'withdraw') return formRedirect('/?view=applications&withdrawn=1');
    return formRedirect(assignmentAction ? '/?view=applications' : '/');
  } catch (error) {
    if (attendanceDestination && account.role === 'Operator') return formRedirect(attendanceDestination + '?error=' + encodeURIComponent(actionError(error)));
    if (action === 'revise-job' && Number.isSafeInteger(job) && job > 0) {
      return formRedirect('/post?edit=' + job + '&error=' + encodeURIComponent(actionError(error)));
    }
    const destination = action === 'post' ? '/post' : action === 'profile' ? '/profile' : assignmentAction ? '/?view=applications' : '/';
    return formRedirect(destination + (assignmentAction ? '&' : '?') + 'error=' + encodeURIComponent(actionError(error)));
  }
}
