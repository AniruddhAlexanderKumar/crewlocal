import { validatePilotRuntime } from './pilot-runtime.mjs';
import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { openAuthDatabase } from './database.mjs';

export const authOrigin = () => new URL(process.env.BETTER_AUTH_URL || 'http://127.0.0.1:3000').origin;
export const normalizeEmail = email => email.trim().toLowerCase();

let auth;
export function getAuth() {
  if (auth) return auth;
  if (process.env.CREWLOCAL_DEPLOYMENT === 'pilot') validatePilotRuntime();
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('Set BETTER_AUTH_SECRET to a random value of at least 32 characters in .env.local.');
  }
  auth = betterAuth({
    secret,
    logger: { disabled: process.env.CREWLOCAL_DEPLOYMENT === 'pilot' },
    baseURL: authOrigin(),
    database: openAuthDatabase(),
    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        // Signup is exposed only through the CrewLocal form handler, which validates the role.
        role: { type: ['Customer', 'Worker', 'Operator'], required: true },
      },
    },
    advanced: { database: { generateId: () => randomUUID() } },
    rateLimit: { enabled: true },
  });
  return auth;
}
