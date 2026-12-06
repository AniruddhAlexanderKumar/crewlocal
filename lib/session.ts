import { hostedSetupRequired } from './pilot-runtime.mjs';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from './auth.mjs';
import type { Account } from './db';

export async function activeAccount(): Promise<Account | null> {
  const requestHeaders = await headers();
  if (hostedSetupRequired()) redirect('/deployment-setup');
  const session = await Promise.resolve().then(() => getAuth().api.getSession({ headers: requestHeaders })).catch(error => {
    if (process.env.CREWLOCAL_VERCEL_MODE === '1') redirect('/deployment-setup');
    throw error;
  });
  if (!session) return null;
  const { id, name, role } = session.user;
  if (role !== 'Customer' && role !== 'Worker' && role !== 'Operator') return null;
  return { id, name, role };
}

export async function requireAccount() {
  const account = await activeAccount();
  if (!account) redirect('/sign-in');
  return account;
}
