import { redirect } from 'next/navigation';
import { activeAccount } from '../../lib/session';
import { AccountForm } from '../account-form';

export default async function SignUp({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await activeAccount()) redirect('/');
  return <AccountForm signup error={(await searchParams).error} />;
}
