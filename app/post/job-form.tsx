'use client';

import { useTranslator } from "../client-language";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { animateNextPage } from '../crew-transition';

export function JobForm({ children, submitLabel, reviewRequired }: { children: ReactNode; submitLabel: string; reviewRequired: boolean }) {
  const t = useTranslator();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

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
        animateNextPage();
        window.location.assign(result.destination);
        return;
      }
      setError(result.error || 'The Crew People could not save this job. Your entries are still here.');
    } catch {
      setError('The connection dropped before The Crew People confirmed the save. Your entries are still here. Try again.');
    }
    submitting.current = false;
    setPending(false);
  }

  return <form method="post" action="/api/action" className="job-form" onSubmit={submit} aria-busy={pending}>
    {error && <p className="alert" role="alert" ref={errorRef} tabIndex={-1}>{t(error)}</p>}
    <fieldset className="job-form-fields" disabled={pending}>{children}</fieldset>
    <div className="post-submit">
      {reviewRequired && <p>{t("An operator will review your request before workers can apply.")}</p>}
      <button className="button primary" disabled={pending}>{submitLabel}</button>
      {pending && <p role="status">{t("Saving your job…")}</p>}
    </div>
  </form>;
}
