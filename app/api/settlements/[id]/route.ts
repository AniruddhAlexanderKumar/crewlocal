import { formRedirect, privateJson, sameOrigin } from '../../../../lib/forms';
import { activeAccount } from '../../../../lib/session';
import { performSettlement, settlementError } from '../../../../lib/settlements';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return privateJson({ error: 'Cross-origin submission.' }, 403);
  const account = await activeAccount();
  if (!account) return formRedirect('/sign-in');
  if (account.role !== 'Operator') return privateJson({ error: 'Only the operator can update settlements.' }, 403);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return privateJson({ error: 'Settlement unavailable.' }, 404);
  const destination = '/settlements/' + id;
  try {
    performSettlement(account, id, await request.formData());
    return formRedirect(destination);
  } catch (error) {
    return formRedirect(destination + '?error=' + encodeURIComponent(settlementError(error)));
  }
}
