import { redirect } from 'next/navigation';
import { activeAccount } from '../../lib/session';
import { AccountForm } from '../account-form';

export default async function SignUp({ searchParams }: { searchParams: Promise<{ error?: string; method?: string; role?: string }> }) {
  if (await activeAccount()) redirect('/');
  const { error, method, role } = await searchParams;
  return <AccountForm phone={method === 'phone'} signup error={error} initialRole={role === 'customer' ? 'Customer' : role === 'worker' ? 'Worker' : undefined} />;
}
