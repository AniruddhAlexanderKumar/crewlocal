import { isAbsolute } from 'node:path';

export function pilotOrigin(env = process.env) {
  return env.BETTER_AUTH_URL || env.RENDER_EXTERNAL_URL;
}

export function validatePilotRuntime(env = process.env) {
  const secret = env.BETTER_AUTH_SECRET || '';
  if (secret.length < 32 || secret !== secret.trim() || new Set(secret).size < 12) {
    throw new Error('Set BETTER_AUTH_SECRET to a strong random value of at least 32 characters.');
  }
  const configuredOrigin = pilotOrigin(env);
  let url;
  try {
    url = new URL(configuredOrigin || '');
  } catch {
    throw new Error('Set BETTER_AUTH_URL to the exact HTTPS origin of the pilot.');
  }
  if (url.protocol !== 'https:' || (configuredOrigin !== url.origin && configuredOrigin !== url.origin + '/')) {
    throw new Error('BETTER_AUTH_URL must be an HTTPS origin without a path, credentials, query, or fragment.');
  }
  if (env.CREWLOCAL_PILOT_MODE !== '1') throw new Error('Production startup requires CREWLOCAL_PILOT_MODE=1.');
  const invite = env.CREWLOCAL_PILOT_INVITE_CODE || '';
  if (invite.length < 16 || invite.length > 256 || invite !== invite.trim() || new Set(invite).size < 10 || invite === secret) {
    throw new Error('Set CREWLOCAL_PILOT_INVITE_CODE to a distinct, random value of 16 to 256 characters.');
  }
  const hosted = env.CREWLOCAL_VERCEL_MODE === '1' || !!env.CREWLOCAL_DATABASE_URL;
  if (hosted) {
    let databaseUrl;
    try { databaseUrl = new URL(env.CREWLOCAL_DATABASE_URL || ''); } catch {}
    if (!databaseUrl || !['libsql:', 'https:'].includes(databaseUrl.protocol) ||
      databaseUrl.username || databaseUrl.password || databaseUrl.search || databaseUrl.hash ||
      !env.CREWLOCAL_DATABASE_TOKEN?.trim()) {
      throw new Error('Set a secure CREWLOCAL_DATABASE_URL and CREWLOCAL_DATABASE_TOKEN.');
    }
  } else if (!env.CREWLOCAL_DB || !isAbsolute(env.CREWLOCAL_DB)) {
    throw new Error('Set CREWLOCAL_DB to an absolute file path on the persistent SQLite volume.');
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid TCP port.');
  if (env.CREWLOCAL_OPERATOR_FEE_INR && !/^\d+(\.\d{1,2})?$/.test(env.CREWLOCAL_OPERATOR_FEE_INR)) {
    throw new Error('CREWLOCAL_OPERATOR_FEE_INR must be a nonnegative INR amount with at most two decimal places.');
  }
  const hostname = env.CREWLOCAL_BIND_HOST || '127.0.0.1';
  if (hostname !== '127.0.0.1' && hostname !== '0.0.0.0') {
    throw new Error('CREWLOCAL_BIND_HOST must be 127.0.0.1 or 0.0.0.0.');
  }
  return { port, hostname };
}

export function hostedSetupRequired() {
  if (process.env.CREWLOCAL_VERCEL_MODE !== '1') return false;
  try { validatePilotRuntime(); return false; } catch { return true; }
}
