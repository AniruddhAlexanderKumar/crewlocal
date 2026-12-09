import { redirect } from 'next/navigation';
import { activeAccount } from '../../lib/session';
import { AccountForm } from '../account-form';

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string; method?: string; created?: string }> }) {
  if (await activeAccount()) redirect('/');
  const { error, method, created } = await searchParams;
  return <AccountForm phone={method === 'phone'} error={error} created={created === '1'} />;
}
