'use client';

import { useState, type FormEvent } from 'react';

type Props = {
  signup: boolean;
  initialRole?: 'Customer' | 'Worker';
  labels: Record<string, string>;
};

export function PhoneAccountForm({ signup, initialRole, labels }: Props) {
  const [details, setDetails] = useState<FormData>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? (details ? 'verify' : 'send');
    const payload = details ?? fields;
    payload.set('mode', signup ? 'sign-up' : 'sign-in');
    payload.set('action', action);
    if (action === 'verify') payload.set('code', String(fields.get('code') ?? ''));
    else payload.delete('code');

    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/account/phone', { method: 'POST', body: payload });
      const result = await response.json();
      if (!response.ok) {
        setError(labels[result.error] ?? labels.unavailable);
      } else if (action === 'send') {
        setDetails(payload);
      } else {
        window.location.assign(result.redirect);
      }
    } catch {
      setError(labels.unavailable);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {error && <p className="alert" role="alert">{error}</p>}
    {details && <p className="notice" role="status">{labels.sent} <bdi>{String(details.get('phone'))}</bdi></p>}
    <form className="job-form" method="post" action="/api/account/phone" onSubmit={submit}>
      {details ? <>
        <label>{labels.sms}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus /></label>
        <button className="button primary" value="verify" disabled={busy}>{labels.verify}</button>
        <button className="button" value="send" formNoValidate disabled={busy}>{labels.resend}</button>
        <button className="button" type="button" disabled={busy} onClick={() => { setDetails(undefined); setError(''); }}>{labels.change}</button>
      </> : <>
        {signup && <label>{labels.name}<input name="name" autoComplete="name" required maxLength={100} /></label>}
        <label>{labels.number}<input name="phone" type="tel" autoComplete="tel" required maxLength={32} />
          <small>{labels.hint}</small>
        </label>
        {signup && <label>{labels.role}<select name="role" defaultValue={initialRole ?? ''} required>
          <option value="" disabled>{labels.choose}</option>
          <option value="Customer">{labels.customer}</option><option value="Worker">{labels.worker}</option>
        </select></label>}
        <button className="button primary" value="send" disabled={busy}>{busy ? labels.sending : labels.send}</button>
      </>}
    </form>
  </>;
}
