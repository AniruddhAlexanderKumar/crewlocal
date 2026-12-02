import { pilotMode } from '../../lib/pilot-config';
import { redirect } from 'next/navigation';
import { activeAccount } from '../../lib/session';
import { AccountForm } from '../account-form';

export default async function SignUp({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await activeAccount()) redirect('/');
  return <AccountForm inviteRequired={pilotMode()} signup error={(await searchParams).error} />;
}
