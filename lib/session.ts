import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from './auth.mjs';
import type { Account } from './db';

export async function activeAccount(): Promise<Account | null> {
  const requestHeaders = await headers();
  if (process.env.CREWLOCAL_VERCEL_MODE === '1') redirect('/deployment-setup');
  const session = await getAuth().api.getSession({ headers: requestHeaders });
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
