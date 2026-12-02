import { isAbsolute } from 'node:path';

export function validatePilotRuntime(env = process.env) {
  const secret = env.BETTER_AUTH_SECRET || '';
  if (secret.length < 32 || secret !== secret.trim() || new Set(secret).size < 12) {
    throw new Error('Set BETTER_AUTH_SECRET to a strong random value of at least 32 characters.');
  }
  let url;
  try {
    url = new URL(env.BETTER_AUTH_URL || '');
  } catch {
    throw new Error('Set BETTER_AUTH_URL to the exact HTTPS origin of the pilot.');
  }
  if (url.protocol !== 'https:' || (env.BETTER_AUTH_URL !== url.origin && env.BETTER_AUTH_URL !== url.origin + '/')) {
    throw new Error('BETTER_AUTH_URL must be an HTTPS origin without a path, credentials, query, or fragment.');
  }
  if (env.CREWLOCAL_PILOT_MODE !== '1') throw new Error('Production startup requires CREWLOCAL_PILOT_MODE=1.');
  const invite = env.CREWLOCAL_PILOT_INVITE_CODE || '';
  if (invite.length < 16 || invite.length > 256 || invite !== invite.trim() || new Set(invite).size < 10 || invite === secret) {
    throw new Error('Set CREWLOCAL_PILOT_INVITE_CODE to a distinct, random value of 16 to 256 characters.');
  }
  if (!env.CREWLOCAL_DB || !isAbsolute(env.CREWLOCAL_DB)) {
    throw new Error('Set CREWLOCAL_DB to an absolute file path on the persistent SQLite volume.');
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid TCP port.');
  if (env.CREWLOCAL_OPERATOR_FEE_INR && !/^\d+(\.\d{1,2})?$/.test(env.CREWLOCAL_OPERATOR_FEE_INR)) {
    throw new Error('CREWLOCAL_OPERATOR_FEE_INR must be a nonnegative INR amount with at most two decimal places.');
  }
  return { port };
}
