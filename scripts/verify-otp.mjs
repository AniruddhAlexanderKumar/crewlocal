import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'crewlocal-otp-'));
Object.assign(process.env, {
  CREWLOCAL_DB: join(directory, 'test.sqlite'),
  BETTER_AUTH_SECRET: 'test-only-secret-for-isolated-phone-verification',
  BETTER_AUTH_URL: 'http://localhost:3000',
  TWILIO_ACCOUNT_SID: 'test', TWILIO_AUTH_TOKEN: 'test', TWILIO_VERIFY_SERVICE_SID: 'test',
});
assert.ok(!process.env.CREWLOCAL_DATABASE_URL, 'Use an isolated SQLite database.');
const delivered = new Set();
globalThis.fetch = async (url, { body }) => {
  assert.match(url, /^https:\/\/verify\.twilio\.com\//);
  const to = body.get('To');
  if (url.endsWith('/Verifications')) {
    assert.equal(body.get('Channel'), 'sms');
    delivered.add(to);
    return Response.json({ status: 'pending' });
  }
  const approved = body.get('Code') === '123456' && delivered.delete(to);
  return Response.json({ status: approved ? 'approved' : 'pending' });
};
try {
  const { getAuth, authOrigin } = await import('../lib/auth.mjs');
  const { db } = await import('../lib/database.mjs');
  const { allowPhoneAttempt, normalizePhone, sendPhoneCode } = await import('../lib/phone-auth.mjs');
  const auth = getAuth();
  const phoneNumber = normalizePhone(' 98765 43210 ');
  assert.equal(phoneNumber, '+919876543210');
  const post = (path, data, cookie) => auth.handler(new Request(authOrigin() + '/api/auth/' + path, {
    method: 'POST',
    headers: { Origin: authOrigin(), 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(data),
  }));
  const send = (number = phoneNumber) => sendPhoneCode(number);
  const verify = (fields = {}, cookie) => post('phone-number/verify', {
    phoneNumber, code: '123456', name: 'Test Worker', role: 'Worker', mode: 'signup', ...fields,
  }, cookie);
  assert.equal(db().prepare('SELECT COUNT(*) AS count FROM user').get().count, 0);
  assert.equal(allowPhoneAttempt('send', phoneNumber, 'test'), true);
  assert.equal(allowPhoneAttempt('send', phoneNumber, 'another-client'), false);
  assert.equal(await send(), true);
  assert.equal((await verify({ code: '000000' })).status, 400);
  assert.equal((await verify({ role: 'Operator' })).ok, false);
  assert.equal(db().prepare('SELECT COUNT(*) AS count FROM user').get().count, 0);
  assert.equal(await send(), true);
  const signup = await verify();
  assert.equal(signup.status, 200);
  assert.ok(signup.headers.getSetCookie().some(value => value.includes('session_token') && value.includes('HttpOnly')));
  const worker = db().prepare('SELECT id, name, role, phoneNumberVerified FROM user WHERE phoneNumber = ?').get(phoneNumber);
  assert.equal(worker.name, 'Test Worker');
  assert.equal(worker.role, 'Worker');
  assert.equal(worker.phoneNumberVerified, 1);
  assert.equal((await verify()).status, 400);
  assert.equal(await send(), true);
  const signin = await verify({ mode: 'signin' });
  assert.equal((await signin.json()).user.id, worker.id);

  const email = 'customer@example.test';
  const password = 'test-password-for-link';
  assert.equal((await post('sign-up/email', { email, password, name: 'Test Customer', role: 'Customer' })).status, 200);
  const emailLogin = await post('sign-in/email', { email, password });
  const customer = (await emailLogin.json()).user;
  const cookie = emailLogin.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const link = (number) => verify({
    phoneNumber: number, mode: 'link', linkAccountId: customer.id, updatePhoneNumber: true,
  }, cookie);
  assert.equal(await send(), true);
  assert.equal((await link(phoneNumber)).status, 400);
  const second = '+919876543211';
  assert.equal(await send(second), true);
  assert.equal((await link(second)).status, 200);
  assert.equal(db().prepare('SELECT phoneNumber FROM user WHERE id = ?').get(customer.id).phoneNumber, second);
  assert.equal(await send(second), true);
  assert.equal((await verify({ phoneNumber: second, mode: 'signin' }).then(result => result.json())).user.id, customer.id);
  console.log('PASS mocked SMS, signup, role guard, invalid and replayed codes, repeat sign-in, rate limit and account linking');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
