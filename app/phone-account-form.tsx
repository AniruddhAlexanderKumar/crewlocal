'use client';

import { useState, type FormEvent } from 'react';
import { useTranslator } from './client-language';

export function PhoneAccountForm({ signup, initialRole }: { signup: boolean; initialRole?: 'Customer' | 'Worker' }) {
  const t = useTranslator();
  const [details, setDetails] = useState<FormData>();
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = new FormData();
    const account = codeSent ? details : form;
    body.set('phone', String(account?.get('phone') ?? ''));
    body.set('action', codeSent ? (signup ? 'sign-up' : 'sign-in') : 'send');
    if (codeSent) {
      body.set('code', String(form.get('code') ?? ''));
      if (signup) {
        body.set('name', String(account?.get('name') ?? ''));
        body.set('role', String(account?.get('role') ?? ''));
      }
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/account/phone', { method: 'POST', body });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error);
      } else if (codeSent) {
        window.location.assign('/');
      } else {
        setDetails(form);
        setCodeSent(true);
      }
    } catch {
      setError('Phone sign-in is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    {error && <p className="alert" role="alert">{t(error)}</p>}
    <form className="job-form" method="post" action="/api/account/phone" onSubmit={submit}>
      {codeSent ? <>
        <p role="status">{t('We sent a code to')} <bdi>{String(details?.get('phone'))}</bdi></p>
        <label>{t('SMS code')}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
        <button className="button primary" disabled={busy}>{signup ? t('Create an account') : t('Sign in')}</button>
        <button className="button" type="button" disabled={busy} onClick={() => { setCodeSent(false); setError(''); }}>{t('Change number or request a new code')}</button>
      </> : <>
        {signup && <label>{t('Name')}<input name="name" autoComplete="name" defaultValue={String(details?.get('name') ?? '')} maxLength={100} required /></label>}
        <label>{t('Phone number')}<input name="phone" type="tel" autoComplete="tel" defaultValue={String(details?.get('phone') ?? '+91 ')} maxLength={32} required />
          <small>{t('Include the country code, such as +91 for India.')}</small>
        </label>
        {signup && <label>{t('Account type')}<select name="role" defaultValue={String(details?.get('role') ?? initialRole ?? '')} required>
          <option value="" disabled>{t('Choose an account type')}</option>
          <option value="Customer">{t('Customer')}</option><option value="Worker">{t('Worker')}</option>
        </select></label>}
        <button className="button primary" disabled={busy}>{t('Send SMS code')}</button>
      </>}
    </form>
  </>;
}
