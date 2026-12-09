import { getTranslator } from '../lib/language-server';
import Link from 'next/link';
import { Brand } from './ui';
import { PhoneAccountForm } from './phone-account-form';
import { phoneAuthEnabled } from '../lib/phone-auth.mjs';

export async function AccountForm({ signup = false, error, created, initialRole, phone }: { signup?: boolean; error?: string; created?: boolean; phone?: boolean; initialRole?: "Customer" | "Worker" }) {
  const t = await getTranslator();
  const smsEnabled = phoneAuthEnabled();
  const usingPhone = smsEnabled && phone;
  const accountPath = signup ? '/sign-up' : '/sign-in';
  const roleQuery = signup && initialRole ? '&role=' + initialRole.toLowerCase() : '';
  return <main className="auth-screen">
    <Brand />
    <div className="form-heading">
      <h1>{signup ? t('Create an account') : t('Sign in')}</h1>
      <p>{signup ? t("Join as a customer to post jobs, or as a worker to find shifts.") : t("Manage jobs and shifts in Jamshedpur.")}</p>
    </div>
    {created && <p className="notice" role="status">{t("Account created. Sign in with your email and password.")}</p>}
    {error && <p className="alert" role="alert">{t(error)}</p>}
    {smsEnabled && <p className="account-link"><Link href={accountPath + '?method=' + (usingPhone ? 'email' : 'phone') + roleQuery}>
      {usingPhone ? t('Continue with email') : t('Continue with phone number')}
    </Link></p>}
    {usingPhone ? <PhoneAccountForm signup={signup} initialRole={initialRole} labels={{
      name: t('Name'), number: t('Phone number'), role: t('Account type'), choose: t('Choose an account type'),
      customer: t('Customer'), worker: t('Worker'), hint: t('Use an Indian mobile number or include your country code.'),
      send: t('Send SMS code'), sending: t('Sending SMS code…'), sent: t('Enter the code sent to'),
      sms: t('SMS code'), resend: t('Resend code'), change: t('Change phone number'),
      verify: signup ? t('Verify and create account') : t('Verify and sign in'),
      phone: t('Enter a valid phone number.'),
      profile: t('Enter your name and choose Customer or Worker.'),
      code: t('The code is incorrect or expired. Try again or request a new code.'),
      signin: t('Check your code. If you are new, create an account first.'),
      limit: t('Too many attempts. Wait a moment and try again.'),
      delivery: t('Could not send a code. Check your number and try again.'),
      unavailable: t('Phone authentication is temporarily unavailable. Try again later.'),
    }} /> : <form className="job-form" method="post" action="/api/account">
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
    <p className="account-link">{signup ? <>{t("Already have an account?")} <Link href={'/sign-in' + (usingPhone ? '?method=phone' : '')}>{t('Sign in')}</Link></> : <>{t("New to The Crew People?")} <Link href={'/sign-up' + (usingPhone ? '?method=phone' : '')}>{t('Create an account')}</Link></>}</p>
  </main>;
}
