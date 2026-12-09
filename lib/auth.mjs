import { pilotOrigin, validatePilotRuntime } from './pilot-runtime.mjs';
import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { phoneNumber } from 'better-auth/plugins/phone-number';
import { phoneAuthEnabled, sendPhoneCode, validPhone, verifyPhoneCode } from './phone-auth.mjs';
import { LibsqlDialect } from '@libsql/kysely-libsql';
import { db, hostedDatabase, openAuthDatabase, schemaReady } from './database.mjs';

export const authOrigin = () => new URL(pilotOrigin() || 'http://127.0.0.1:3000').origin;
export const normalizeEmail = email => email.trim().toLowerCase();

let auth;
export function getAuth() {
  if (auth) return auth;
  if (process.env.CREWLOCAL_DEPLOYMENT === 'pilot' || process.env.CREWLOCAL_VERCEL_MODE === '1') validatePilotRuntime();
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('Set BETTER_AUTH_SECRET to a random value of at least 32 characters in .env.local.');
  }
  const phoneEnabled = phoneAuthEnabled();
  if (hostedDatabase() && !schemaReady(db(), phoneEnabled ? 2 : 1)) throw new Error('Run the hosted database migration before starting CrewLocal.');
  const database = hostedDatabase()
    ? { dialect: new LibsqlDialect({ url: process.env.CREWLOCAL_DATABASE_URL.replace(/^libsql:/, 'https:'), authToken: process.env.CREWLOCAL_DATABASE_TOKEN }), type: 'sqlite', transaction: true }
    : openAuthDatabase();
  auth = betterAuth({
    secret,
    logger: { disabled: process.env.NODE_ENV === 'production' },
    baseURL: authOrigin(),
    database,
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
    plugins: phoneEnabled ? [phoneNumber({
      phoneNumberValidator: validPhone,
      sendOTP: sendPhoneCode,
      verifyOTP: verifyPhoneCode,
      signUpOnVerification: { getTempEmail: () => randomUUID() + '@phone.invalid' },
    })] : [],
    databaseHooks: {
      user: { create: { before: async (user, context) => {
        if (context?.path === '/phone-number/verify') {
          return { data: { ...user, name: context.body.name } };
        }
      } } },
    },
    advanced: { database: { generateId: () => randomUUID() } },
    rateLimit: { enabled: true },
  });
  return auth;
}
