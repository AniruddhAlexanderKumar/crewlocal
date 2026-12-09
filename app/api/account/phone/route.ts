import { authOrigin, getAuth } from '../../../../lib/auth.mjs';
import { privateJson, sameOrigin } from '../../../../lib/forms';
import { normalizePhone, phoneAuthEnabled, validPhone } from '../../../../lib/phone-auth.mjs';
import { hostedSetupRequired } from '../../../../lib/pilot-runtime.mjs';

export async function POST(request: Request) {
  if (!phoneAuthEnabled() || hostedSetupRequired()) {
    return privateJson({ error: 'Phone sign-in is temporarily unavailable.' }, 503);
  }
  if (!sameOrigin(request)) return privateJson({ error: 'Cross-origin submission' }, 403);
  const form = await request.formData().catch(() => null);
  const field = (key: string) => String(form?.get(key) ?? '');
  const action = field('action');
  const send = action === 'send';
  const signup = action === 'sign-up';
  if (!send && !signup && action !== 'sign-in') return privateJson({ error: 'Unknown account action' }, 400);

  const phoneNumber = normalizePhone(field('phone'));
  if (!validPhone(phoneNumber)) return privateJson({ error: 'Enter a phone number with its country code.' }, 400);
  const code = field('code').trim();
  const name = field('name').trim();
  const role = field('role');
  if (!send && !/^\d{6}$/.test(code)) return privateJson({ error: 'Enter the six-digit SMS code.' }, 400);
  if (signup && (!name || name.length > 100 || (role !== 'Customer' && role !== 'Worker'))) {
    return privateJson({ error: 'Enter your name and choose Customer or Worker.' }, 400);
  }

  const origin = authOrigin();
  const path = send ? 'send-otp' : 'verify';
  const body = send ? { phoneNumber } : { phoneNumber, code, ...(signup && { name, role }) };
  // Public callers can only send a code or verify it with the fields validated above.
  const result = await Promise.resolve().then(() => getAuth().handler(new Request(origin + '/api/auth/phone-number/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  }))).catch(() => null);

  if (result?.status === 429) return privateJson({ error: 'Too many attempts. Wait a moment and try again.' }, 429);
  if (result?.status === 409) return privateJson({ error: 'This number already has an account. Sign in instead.' }, 409);
  if (result?.status === 404 && !send) return privateJson({ error: 'This number has no phone account. Create an account first.' }, 404);
  if (!result || result.status >= 500) {
    return privateJson({ error: 'Phone sign-in is temporarily unavailable.' }, 503);
  }
  if (!result.ok) {
    return privateJson({ error: send ? 'Could not send an SMS code. Check your number and try again.' : 'The SMS code is incorrect or expired.' }, 400);
  }
  const response = privateJson({ ok: true });
  for (const cookie of result.headers.getSetCookie()) response.headers.append('Set-Cookie', cookie);
  return response;
}
