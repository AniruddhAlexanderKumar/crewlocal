import { APIError } from 'better-auth/api';
import { db } from './database.mjs';

export const phoneAuthEnabled = () => Boolean(
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_VERIFY_SERVICE_SID
);

export const normalizePhone = input => input.trim().replace(/[\s()-]/g, '');
export const validPhone = phone => /^\+[1-9]\d{7,14}$/.test(phone);

async function twilioVerify(endpoint, fields) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID } = process.env;
  const url = 'https://verify.twilio.com/v2/Services/' + encodeURIComponent(TWILIO_VERIFY_SERVICE_SID) + '/' + endpoint;
  return fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(TWILIO_ACCOUNT_SID + ':' + TWILIO_AUTH_TOKEN).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  }).catch(() => null);
}

export async function sendPhoneCode({ phoneNumber }) {
  const result = await twilioVerify('Verifications', { To: phoneNumber, Channel: 'sms' });
  if (result?.status === 429) throw new APIError('TOO_MANY_REQUESTS');
  if (!result?.ok) throw new APIError('SERVICE_UNAVAILABLE');
}

export async function verifyPhoneCode({ phoneNumber, code }, context) {
  const result = await twilioVerify('VerificationCheck', { To: phoneNumber, Code: code });
  if (result?.status === 429) throw new APIError('TOO_MANY_REQUESTS');
  if (!result || result.status >= 500) throw new APIError('SERVICE_UNAVAILABLE');
  if (!result.ok || (await result.json()).status !== 'approved') return false;
  const account = db().prepare('SELECT role FROM user WHERE phoneNumber = ? AND phoneNumberVerified = 1').get(phoneNumber);
  if (context.body.role && account) throw new APIError('CONFLICT');
  if (!context.body.role && (!account || account.role === 'Operator')) throw new APIError('NOT_FOUND');
  return true;
}
