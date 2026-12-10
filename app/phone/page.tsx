import Link from 'next/link';
import { redirect } from 'next/navigation';
import { db } from '../../lib/database.mjs';
import { getTranslator } from '../../lib/language-server';
import { phoneEnabled } from '../../lib/phone-auth.mjs';
import { activeAccount } from '../../lib/session';
import { Brand } from '../brand';
import { PhoneForm } from './phone-form';

export default async function PhonePage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const account = await activeAccount();
  const { mode: requested } = await searchParams;
  const mode = account ? 'link' : requested === 'signup' ? 'signup' : 'signin';
  if (!phoneEnabled() || account?.role === 'Operator') redirect(account ? '/' : '/sign-in');
  const linked = account && db().prepare('SELECT phoneNumber FROM user WHERE id = ?').get(account.id)?.phoneNumber;
  const t = await getTranslator();
  return <main className="auth-screen">
    <Brand />
    <div className="form-heading"><h1>{t(mode === 'link' ? 'Add a phone number' : mode === 'signup' ? 'Sign up with phone' : 'Sign in with phone')}</h1></div>
    {linked ? <p className="notice" role="status">{t('Your phone number is verified.')}</p> : <PhoneForm mode={mode} />}
    <p className="account-link"><Link href={account ? '/' : mode === 'signup' ? '/sign-up' : '/sign-in'}>
      {t(account ? 'Back to workspace' : 'Continue with email')}
    </Link></p>
  </main>;
}
