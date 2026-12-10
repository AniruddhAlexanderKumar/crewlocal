import { phoneEnabled } from '../lib/phone-auth.mjs';
import { getTranslator } from '../lib/language-server';
import Link from 'next/link';
import { Brand } from './brand';
import { CrewLink } from './crew-transition';

export async function AccountForm({ signup = false, error, created, initialRole }: { signup?: boolean; error?: string; created?: boolean; initialRole?: "Customer" | "Worker" }) {
  const t = await getTranslator();
  return <main className="auth-screen">
    <Brand />
    <div className="form-heading">
      <h1>{signup ? t('Create an account') : t('Sign in')}</h1>
      <p>{signup ? t("Join as a customer to post jobs, or as a worker to find shifts.") : t("Manage jobs and shifts in Jamshedpur.")}</p>
    </div>
    {created && <p className="notice" role="status">{t("Account created. Sign in with your email and password.")}</p>}
    {error && <p className="alert" role="alert">{t(error)}</p>}
    <form className="job-form" method="post" action="/api/account" data-crew-transition={!signup ? "" : undefined}>
      <input type="hidden" name="action" value={signup ? 'sign-up' : 'sign-in'} />
      {signup && <label>{t('Name')}<input name="name" autoComplete="name" required maxLength={100} /></label>}
      <label>{t('Email')}<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
      <label>{t('Password')}<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 12 : undefined} maxLength={128} />{signup && <small>{t("Use at least 12 characters.")}</small>}</label>
      {signup && <label>{t('Account type')}<select name="role" defaultValue={initialRole ?? ""} required>
        <option value="" disabled>{t("Choose an account type")}</option>
        <option value="Customer">{t('Customer')}</option><option value="Worker">{t('Worker')}</option>
      </select></label>}
      <button className="button primary">{signup ? t('Create an account') : t('Sign in')}</button>
    </form>
    {phoneEnabled() && <p className="account-link"><Link href={signup ? "/phone?mode=signup" : "/phone"}>{t("Continue with phone")}</Link></p>}
    <p className="account-link">{signup ? <>{t("Already have an account?")} <CrewLink href="/sign-in">{t('Sign in')}</CrewLink></> : <>{t("New to The Crew People?")} <Link href="/sign-up">{t('Create an account')}</Link></>}</p>
  </main>;
}
