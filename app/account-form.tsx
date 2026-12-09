import { getTranslator } from '../lib/language-server';
import Link from 'next/link';
import { PhoneAccountForm } from './phone-account-form';
import { phoneAuthEnabled } from '../lib/phone-auth.mjs';
import { Brand } from './ui';

export async function AccountForm({ signup = false, error, created, initialRole, phone }: { phone?: boolean; signup?: boolean; error?: string; created?: boolean; initialRole?: "Customer" | "Worker" }) {
  const t = await getTranslator();
  const canUsePhone = phoneAuthEnabled();
  const usePhone = canUsePhone && phone;
  const currentPath = signup ? '/sign-up' : '/sign-in';
  const switchParams = new URLSearchParams();
  if (!usePhone) switchParams.set('method', 'phone');
  if (initialRole) switchParams.set('role', initialRole.toLowerCase());
  const switchHref = currentPath + (switchParams.size ? '?' + switchParams : '');
  const otherMethod = usePhone ? '?method=phone' : '';
  return <main className="auth-screen">
    <Brand />
    <div className="form-heading">
      <h1>{signup ? t('Create an account') : t('Sign in')}</h1>
      <p>{signup ? t("Join as a customer to post jobs, or as a worker to find shifts.") : t("Manage jobs and shifts in Jamshedpur.")}</p>
    </div>
    {created && <p className="notice" role="status">{t("Account created. Sign in with your email and password.")}</p>}
    {error && <p className="alert" role="alert">{t(error)}</p>}
    {usePhone ? <PhoneAccountForm signup={signup} initialRole={initialRole} /> : <form className="job-form" method="post" action="/api/account">
      <input type="hidden" name="action" value={signup ? 'sign-up' : 'sign-in'} />
      {signup && <label>{t('Name')}<input name="name" autoComplete="name" required maxLength={100} /></label>}
      <label>{t('Email')}<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
      <label>{t('Password')}<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 12 : undefined} maxLength={128} />{signup && <small>{t("Use at least 12 characters.")}</small>}</label>
      {signup && <label>{t('Account type')}<select name="role" defaultValue={initialRole ?? ""} required>
        <option value="" disabled>{t("Choose an account type")}</option>
        <option value="Customer">{t('Customer')}</option><option value="Worker">{t('Worker')}</option>
      </select></label>}
      <button className="button primary">{signup ? t('Create an account') : t('Sign in')}</button>
    </form>}
    {canUsePhone && <p className="account-link"><Link href={switchHref}>{usePhone ? t('Continue with email') : t('Continue with phone number')}</Link></p>}
    <p className="account-link">{signup ? <>{t("Already have an account?")} <Link href={'/sign-in' + otherMethod}>{t('Sign in')}</Link></> : <>{t("New to The Crew People?")} <Link href={'/sign-up' + otherMethod}>{t('Create an account')}</Link></>}</p>
  </main>;
}
