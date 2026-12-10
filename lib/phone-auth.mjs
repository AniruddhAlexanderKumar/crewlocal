import { createHmac, randomUUID } from 'node:crypto';
import { db } from './database.mjs';

const credentials = () => [process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN, process.env.TWILIO_VERIFY_SERVICE_SID];
export const phoneConfigured = () => credentials().every(Boolean);
export const phoneEnabled = () => phoneConfigured() &&
  !!db().prepare('SELECT version FROM crewlocal_schema WHERE version = 2').get();

export function normalizePhone(input) {
  const cleaned = input.trim().replace(/[\s()-]/g, '');
  const phone = cleaned.length === 10 ? '+91' + cleaned : cleaned;
  return /^\+91[6-9]\d{9}$/.test(phone) ? phone : null;
}

export const phoneEmailDomain = '@phone.crewlocal.invalid';

async function verifyRequest(endpoint, fields) {
  const [account, token, service] = credentials();
  const result = await fetch('https://verify.twilio.com/v2/Services/' + encodeURIComponent(service) + '/' + endpoint, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(account + ':' + token).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(8_000),
    redirect: 'error',
  });
  if (!result.ok) return false;
  const data = await result.json();
  return data.status === (endpoint === 'Verifications' ? 'pending' : 'approved');
}

export const sendPhoneCode = phoneNumber =>
  verifyRequest('Verifications', { To: phoneNumber, Channel: 'sms' });

export const phonePluginOptions = {
  phoneNumberValidator: number => normalizePhone(number) === number,
  async verifyOTP({ phoneNumber, code }, context) {
    if (!await verifyRequest('VerificationCheck', { To: phoneNumber, Code: code })) return false;
    const owner = db().prepare('SELECT role FROM user WHERE phoneNumber = ?').get(phoneNumber);
    if (owner?.role === 'Operator') return false;
    const { mode } = context.body;
    if (mode === 'link') {
      const current = db().prepare('SELECT phoneNumber, role FROM user WHERE id = ?').get(context.body.linkAccountId);
      return !owner && !!current && !current.phoneNumber && current.role !== 'Operator';
    }
    return mode === 'signup' || (mode === 'signin' && !!owner);
  },
  signUpOnVerification: { getTempEmail: () => randomUUID() + phoneEmailDomain },
};

export function allowPhoneAttempt(action, number, ip) {
  const now = Math.floor(Date.now() / 1000);
  const send = action === 'send';
  const database = db();
  const charge = (scope, value, seconds, limit) => {
    const digest = createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(value).digest('hex');
    return !!database.prepare(`
      INSERT INTO phone_rate_limits (key, expires, count) VALUES (?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET
        count = CASE WHEN expires <= ? THEN 1 ELSE count + 1 END,
        expires = CASE WHEN expires <= ? THEN excluded.expires ELSE expires END
      WHERE expires <= ? OR count < ?
      RETURNING count
    `).get(scope + ':' + digest, now + seconds, now, now, now, limit);
  };
  if (!charge(action + ':ip', ip, 600, send ? 12 : 30)) return false;
  database.prepare('DELETE FROM phone_rate_limits WHERE expires <= ?').run(now);
  if (send && !charge('cooldown', number, 60, 1)) return false;
  return charge(action + ':number', number, 600, send ? 3 : 5);
}
