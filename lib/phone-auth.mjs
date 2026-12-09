export const phoneEmailDomain = '@phone.crewlocal.invalid';

export function phoneAuthEnabled() {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_VERIFY_SERVICE_SID);
}

export function normalizePhone(value) {
  const number = value.trim().replace(/[\s()-]/g, '');
  const international = /^[6-9]\d{9}$/.test(number) ? '+91' + number : number;
  return /^\+[1-9]\d{7,14}$/.test(international) ? international : null;
}

async function verifyRequest(path, fields) {
  const { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: token, TWILIO_VERIFY_SERVICE_SID: service } = process.env;
  return fetch('https://verify.twilio.com/v2/Services/' + encodeURIComponent(service) + '/' + path, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(account + ':' + token).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(8000),
  });
}

export async function sendPhoneCode({ phoneNumber }) {
  const response = await verifyRequest('Verifications', { To: phoneNumber, Channel: 'sms' });
  if (!response.ok) throw new Error('SMS verification request failed.');
}

export async function checkPhoneCode({ phoneNumber, code }) {
  const response = await verifyRequest('VerificationCheck', { To: phoneNumber, Code: code });
  if (response.status === 400 || response.status === 404 || response.status === 429) return false;
  if (!response.ok) throw new Error('SMS verification check failed.');
  return (await response.json()).status === 'approved';
}
