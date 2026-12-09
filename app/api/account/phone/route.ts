import { authOrigin, getAuth } from '../../../../lib/auth.mjs';
import { privateJson, sameOrigin } from '../../../../lib/forms';
import { normalizePhone, phoneAuthEnabled } from '../../../../lib/phone-auth.mjs';
import { hostedSetupRequired } from '../../../../lib/pilot-runtime.mjs';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return privateJson({ error: 'origin' }, 403);
  if (hostedSetupRequired() || !phoneAuthEnabled()) return privateJson({ error: 'unavailable' }, 503);

  const form = await request.formData().catch(() => null);
  const field = (key: string) => String(form?.get(key) ?? '');
  const number = normalizePhone(field('phone'));
  if (!number) return privateJson({ error: 'phone' }, 400);

  const action = field('action');
  const sending = action === 'send';
  if (!sending && action !== 'verify') return privateJson({ error: 'invalid' }, 400);

  const signup = field('mode') === 'sign-up';
  const name = field('name').trim();
  const role = field('role');
  if (signup && (!name || name.length > 100 || (role !== 'Customer' && role !== 'Worker'))) {
    return privateJson({ error: 'profile' }, 400);
  }

  const code = field('code').trim();
  if (!sending && !/^\d{6}$/.test(code)) return privateJson({ error: 'code' }, 400);
  const body = sending ? { phoneNumber: number } : { phoneNumber: number, code, ...(signup && { name, role }) };
  const headers = new Headers({ 'Content-Type': 'application/json', Origin: authOrigin() });
  for (const name of ['user-agent', 'x-forwarded-for', 'x-real-ip']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const path = sending ? 'send-otp' : 'verify';
  const result = await Promise.resolve().then(() => getAuth().handler(new Request(authOrigin() + '/api/auth/phone-number/' + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  }))).catch(() => null);
  if (!result || result.status >= 500) return privateJson({ error: sending ? 'delivery' : 'unavailable' }, 503);
  if (result.status === 429) return privateJson({ error: 'limit' }, 429);
  if (!result.ok) return privateJson({ error: sending ? 'delivery' : signup ? 'code' : 'signin' }, 400);
  if (sending) return privateJson({ sent: true });

  const session = await result.json();
  const response = privateJson({ redirect: session.user?.role === 'Operator' ? '/pilot' : '/' });
  for (const cookie of result.headers.getSetCookie()) response.headers.append('Set-Cookie', cookie);
  return response;
}
