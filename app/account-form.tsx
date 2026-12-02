import Link from 'next/link';
import { Brand } from './ui';

export function AccountForm({ signup = false, inviteRequired = false, error, created }: { signup?: boolean; inviteRequired?: boolean; error?: string; created?: boolean }) {
  return <main className="auth-screen">
    <Brand />
    <div className="form-heading">
      <h1>{signup ? 'Create your account' : 'Sign in to CrewLocal'}</h1>
      <p>{signup ? 'Join as a customer to post jobs, or as a worker to find shifts.' : 'Manage jobs and shifts in Jamshedpur.'}</p>
    </div>
    {created && <p className="notice" role="status">Account created. Sign in with your email and password.</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    <form className="job-form" method="post" action="/api/account">
      <input type="hidden" name="action" value={signup ? 'sign-up' : 'sign-in'} />
      {signup && <label>Name<input name="name" autoComplete="name" required maxLength={100} /></label>}
      <label>Email<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
      <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 12 : undefined} maxLength={128} />{signup && <small>Use at least 12 characters.</small>}</label>
      {signup && <label>Account type<select name="role" defaultValue="" required>
        <option value="" disabled>Choose an account type</option>
        <option>Customer</option><option>Worker</option>
      </select></label>}
      {signup && inviteRequired && <label>Pilot invite code<input name="invite" type="password" required maxLength={256} autoComplete="off" /></label>}
      <button className="button primary">{signup ? 'Create account' : 'Sign in'}</button>
    </form>
    <p className="account-link">{signup ? <>Already have an account? <Link href="/sign-in">Sign in</Link></> : <>New to CrewLocal? <Link href="/sign-up">Create an account</Link></>}</p>
  </main>;
}
