'use client';

import { useState, type FormEvent } from 'react';
import { useTranslator } from '../client-language';
import { animateNextPage } from '../crew-transition';

export function PhoneForm({ mode }: { mode: 'signup' | 'signin' | 'link' }) {
  const t = useTranslator();
  const [details, setDetails] = useState({ phone: '', name: '', role: '' });
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [resendAt, setResendAt] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const action = submitter?.value === 'resend' || !sent ? 'send' : 'verify';
    if (action === 'send' && Date.now() < resendAt) {
      setError('Wait one minute before requesting a new code.');
      return;
    }
    const code = new FormData(event.currentTarget).get('code');
    setPending(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/phone', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...details, mode, action, code }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error);
      } else if (action === 'send') {
        setSent(true);
        setResendAt(Date.now() + 60_000);
        setMessage('Code sent. Check your text messages.');
      } else if (mode === 'link') {
        window.location.assign('/phone?linked=1');
      } else {
        animateNextPage();
        window.location.assign('/');
      }
    } catch {
      setError('Phone verification is temporarily unavailable.');
    } finally {
      setPending(false);
    }
  }

  return <form className="job-form" onSubmit={submit} aria-busy={pending}>
    {error && <p className="alert" role="alert">{t(error)}</p>}
    {message && <p className="notice" role="status">{t(message)}</p>}
    <fieldset className="job-form-fields" disabled={sent || pending}>
      {mode === 'signup' && <>
        <label>{t('Name')}<input autoComplete="name" required maxLength={100} value={details.name}
          onChange={event => setDetails({ ...details, name: event.target.value })} /></label>
        <label>{t('Account type')}<select required value={details.role}
          onChange={event => setDetails({ ...details, role: event.target.value })}>
          <option value="" disabled>{t('Choose an account type')}</option>
          <option value="Customer">{t('Customer')}</option><option value="Worker">{t('Worker')}</option>
        </select></label>
      </>}
      <label>{t('Indian mobile number')}<input type="tel" autoComplete="tel" placeholder="+91" required maxLength={32}
        value={details.phone} onChange={event => setDetails({ ...details, phone: event.target.value })} /></label>
    </fieldset>
    {sent && <label>{t('Six-digit code')}<input name="code" inputMode="numeric" autoComplete="one-time-code"
      pattern="[0-9]{6}" maxLength={6} required /></label>}
    <button className="button primary" disabled={pending}>{t(sent ? 'Verify code' : 'Send code')}</button>
    {sent && <div className="responses">
      <button className="button secondary" type="submit" value="resend" formNoValidate disabled={pending}>{t('Resend code')}</button>
      <button className="button secondary" type="button" disabled={pending} onClick={() => {
        setSent(false); setError(''); setMessage(''); setResendAt(0);
      }}>{t('Change number')}</button>
    </div>}
  </form>;
}
