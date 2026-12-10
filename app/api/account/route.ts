import { hostedSetupRequired } from '../../../lib/pilot-runtime.mjs';
import { authOrigin, getAuth, normalizeEmail } from '../../../lib/auth.mjs';
import { phoneEmailDomain } from '../../../lib/phone-auth.mjs';
import { formRedirect, privateJson, sameOrigin } from '../../../lib/forms';

export async function POST(request: Request) {
  if (hostedSetupRequired()) return privateJson({ error: 'The Crew People is awaiting server setup.' }, 503);
  if (!sameOrigin(request)) return new Response('Cross-origin submission', { status: 403 });
  const form = await request.formData();
  const field = (key: string) => String(form.get(key) ?? '');
  const action = field('action');
  const signup = action === 'sign-up';
  const signout = action === 'sign-out';
  if (!signup && !signout && action !== 'sign-in') return new Response('Unknown account action', { status: 400 });

  const failure = (message: string) => formRedirect((signup ? '/sign-up' : '/sign-in') + '?error=' + encodeURIComponent(message));
  const email = normalizeEmail(field('email'));
  const password = field('password');
  const name = field('name').trim();
  const role = field('role');
  if (signup && role !== 'Customer' && role !== 'Worker') {
    return failure('Choose Customer or Worker to create an account.');
  }
  if (signup && (!name || name.length > 100 || password.length < 12 || password.length > 128)) {
    return failure('Enter a name and a password between 12 and 128 characters.');
  }
  if (!signout && (!email || email.endsWith(phoneEmailDomain) || email.length > 254 || !password || password.length > 128)) {
    return failure('Enter a valid email and password.');
  }

  const headers = new Headers({ 'Content-Type': 'application/json', Origin: authOrigin() });
  const cookie = request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  const clientIp = request.headers.get('x-vercel-forwarded-for');
  if (process.env.VERCEL === '1' && clientIp) headers.set('x-vercel-forwarded-for', clientIp);
  const path = signup ? 'sign-up/email' : signout ? 'sign-out' : 'sign-in/email';
  // Better Auth routes are called internally so the public form controls all accepted inputs.
  const result = await Promise.resolve().then(() => getAuth().handler(new Request(authOrigin() + '/api/auth/' + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(signup ? { name, email, password, role } : signout ? {} : { email, password }),
  }))).catch(error => {
    if (process.env.CREWLOCAL_VERCEL_MODE === '1') return null;
    throw error;
  });
  if (!result) return privateJson({ error: 'The Crew People is temporarily unavailable. Ask the pilot owner to check the deployment.' }, 503);
  if (!result.ok) {
    if (result.status === 429) return failure('Too many attempts. Wait a moment and try again.');
    if (signout) return new Response('Could not sign out. Please retry.', { status: 500 });
    return failure(signup ? 'Could not create your account. Check your email or sign in if you already have an account.' : 'Email or password is incorrect.');
  }
  const signedIn = !signup && !signout ? await result.json() : null;
  const response = formRedirect(signup ? '/sign-in?created=1' : signout ? '/sign-in' : signedIn?.user?.role === 'Operator' ? '/pilot' : '/');
  for (const cookie of result.headers.getSetCookie()) response.headers.append('Set-Cookie', cookie);
  return response;
}
