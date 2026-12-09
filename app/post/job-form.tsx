'use client';

import { useTranslator } from "../client-language";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import DepotOrderButton from '../../components/ui/depot-order-button';

export function JobForm({ children, submitLabel }: { children: ReactNode; submitLabel: string }) {
  const t = useTranslator();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [destination, setDestination] = useState('');
  const submitting = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || destination) return;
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
        setDestination(result.destination);
        return;
      }
      setError(result.error || 'The Crew People could not save this job. Your entries are still here.');
    } catch {
      setError('The connection dropped before The Crew People confirmed the save. Your entries are still here. Try again.');
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return <form method="post" action="/api/action" className="job-form" onSubmit={submit} aria-busy={pending}>
    {error && <p className="alert" role="alert" ref={errorRef} tabIndex={-1}>{t(error)}</p>}
    <fieldset className="job-form-fields" disabled={pending || !!destination}>{children}</fieldset>
    <DepotOrderButton label={submitLabel} pending={pending} saved={!!destination}
      onAnimationEnd={() => window.location.assign(destination)} />
    {pending && <p role="status">{t("Saving your job…")}</p>}
    {destination && <p role="status">{t("Job saved.")} <a href={destination}>{t("Go to My jobs")}</a></p>}
  </form>;
}
