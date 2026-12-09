import { redirect } from 'next/navigation';
import { activeAccount } from '../../lib/session';
import { AccountForm } from '../account-form';

export default async function SignUp({ searchParams }: { searchParams: Promise<{ error?: string; role?: string }> }) {
  if (await activeAccount()) redirect('/');
  const { error, role } = await searchParams;
  return <AccountForm signup error={error} initialRole={role === 'customer' ? 'Customer' : role === 'worker' ? 'Worker' : undefined} />;
}
