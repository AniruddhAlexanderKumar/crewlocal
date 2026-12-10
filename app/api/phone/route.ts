import { isIP } from 'node:net';
import { authOrigin, getAuth } from '../../../lib/auth.mjs';
import { allowPhoneAttempt, normalizePhone, phoneEnabled, sendPhoneCode } from '../../../lib/phone-auth.mjs';
import { privateJson, sameOrigin } from '../../../lib/forms';

const unavailable = () => privateJson({ error: 'Phone verification is temporarily unavailable.' }, 503);

export async function POST(request: Request) {
  if (!sameOrigin(request)) return privateJson({ error: 'Cross-origin submission.' }, 403);
  try {
    if (!phoneEnabled()) return unavailable();
    const body = await request.json().catch(() => null);
    const number = typeof body?.phone === 'string' && body.phone.length <= 32 ? normalizePhone(body.phone) : null;
    if (!number) return privateJson({ error: 'Enter a valid Indian mobile number.' }, 400);
    const { action, mode, code, role } = body;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!['send', 'verify'].includes(action) || !['signup', 'signin', 'link'].includes(mode) ||
        (action === 'verify' && (typeof code !== 'string' || !/^\d{6}$/.test(code)))) {
      return privateJson({ error: 'Enter the six-digit code.' }, 400);
    }
    if (mode === 'signup' && (!name || name.length > 100 || !['Customer', 'Worker'].includes(role))) {
      return privateJson({ error: 'Enter your name and choose Customer or Worker.' }, 400);
    }

    const auth = getAuth();
    const session = await auth.api.getSession({ headers: request.headers });
    if (mode === 'link' ? !session || session.user.role === 'Operator' : !!session) {
      return privateJson({ error: 'This account cannot use this phone verification action.' }, 403);
    }

    const forwarded = process.env.VERCEL === '1' ? request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() : undefined;
    const ip = forwarded && isIP(forwarded) ? forwarded : 'shared';
    if (!allowPhoneAttempt(action, number, ip)) {
      return privateJson({ error: 'Too many attempts. Wait a moment and try again.' }, 429);
    }
    if (action === 'send') return await sendPhoneCode(number) ? privateJson({ ok: true }) : unavailable();

    const headers = new Headers({ 'Content-Type': 'application/json', Origin: authOrigin() });
    const cookie = request.headers.get('cookie');
    if (cookie) headers.set('cookie', cookie);
    if (forwarded && isIP(forwarded)) headers.set('x-vercel-forwarded-for', forwarded);
    const response = await auth.handler(new Request(authOrigin() + '/api/auth/phone-number/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        phoneNumber: number, code, mode,
        ...(mode === 'signup' ? { name, role } : {}),
        ...(mode === 'link' ? { linkAccountId: session!.user.id, updatePhoneNumber: true } : {}),
      }),
    }));
    if (response.status === 429) return privateJson({ error: 'Too many attempts. Wait a moment and try again.' }, 429);
    if (response.status >= 500) return unavailable();
    if (!response.ok) return privateJson({ error: 'The code could not be verified. Check it or request a new one.' }, 400);
    const result = privateJson({ ok: true });
    for (const value of response.headers.getSetCookie()) result.headers.append('Set-Cookie', value);
    return result;
  } catch {
    return unavailable();
  }
}
