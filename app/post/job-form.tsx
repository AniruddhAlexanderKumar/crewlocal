'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';

export function JobForm({ children }: { children: ReactNode }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const body = new FormData(event.currentTarget);
    submitting.current = true;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/action', { method: 'POST', body, headers: { Accept: 'application/json' } });
      if (response.redirected && new URL(response.url).pathname === '/sign-in') {
        window.location.assign('/sign-in');
        return;
      }
      const result = await response.json() as { error?: string; destination?: string };
      if (response.ok && result.destination) {
        window.location.assign(result.destination);
        return;
      }
      setError(result.error || 'CrewLocal could not save this job. Your entries are still here.');
    } catch {
      setError('The connection dropped before CrewLocal confirmed the save. Your entries are still here. Try again.');
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return <form method="post" action="/api/action" className="job-form" onSubmit={submit} aria-busy={pending}>
    {error && <p className="alert" role="alert">{error}</p>}
    <fieldset className="job-form-fields" disabled={pending}>{children}</fieldset>
    {pending && <p role="status">Saving your job…</p>}
  </form>;
}
