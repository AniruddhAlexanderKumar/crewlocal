'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { formatAttendanceTime } from '../lib/attendance';
import { translate, type Language } from '../lib/languages';
import type { RoomMessage } from '../lib/coordination';

type MessagePage = { messages: RoomMessage[]; more: boolean; readOnly: boolean };

export function RoomChat({ job, completed, language }: { job: number; completed: boolean; language: Language }) {
  const t = (label: string) => translate(language, label);
  const endpoint = '/api/rooms/' + job + '/messages';
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [older, setOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [readOnly, setReadOnly] = useState(completed);
  const [unavailable, setUnavailable] = useState(false);
  const [draft, setDraft] = useState('');
  const [retry, setRetry] = useState<{ key: string; body: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const scroll = useRef<{ before: boolean; height: number } | null>(null);
  const newest = useRef<number | null>(null);
  const revoked = useRef(false);
  const polling = useRef(false);
  const submitting = useRef(false);

  const revoke = useCallback(() => {
    revoked.current = true;
    setUnavailable(true);
    setMessages([]);
    setDraft('');
    setRetry(null);
  }, []);

  const readPage = useCallback(async (query: string, signal?: AbortSignal): Promise<MessagePage | undefined> => {
    if (revoked.current) return;
    const response = await fetch(endpoint + query, { cache: 'no-store', signal });
    if (signal?.aborted || revoked.current) return;
    if (response.status === 404 || response.status === 401) {
      revoke();
      return;
    }
    if (!response.ok) throw new Error('Could not load conversation. Try again.');
    const data = await response.json() as MessagePage;
    if (revoked.current || signal?.aborted) return;
    if (data.readOnly) setReadOnly(true);
    if (data.messages.length === 0) return data;
    const element = list.current;
    if (query.startsWith('?before=')) {
      scroll.current = { before: true, height: element?.scrollHeight ?? 0 };
    } else if (!element || element.scrollHeight - element.scrollTop - element.clientHeight < 70) {
      scroll.current = { before: false, height: 0 };
    }
    setMessages(current => {
      if (revoked.current) return [];
      const merged = new Map(current.map(message => [message.id, message]));
      for (const message of data.messages) merged.set(message.id, message);
      return [...merged.values()].sort((a, b) => a.id - b.id);
    });
    return data;
  }, [endpoint, revoke]);

  useLayoutEffect(() => {
    const element = list.current;
    if (!element || !scroll.current) return;
    if (scroll.current.before) element.scrollTop += element.scrollHeight - scroll.current.height;
    else element.scrollTop = element.scrollHeight;
    scroll.current = null;
  }, [messages]);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (polling.current || revoked.current) return;
    polling.current = true;
    try {
      let more = false;
      do {
        const cursor = newest.current;
        const data = await readPage(cursor === null ? '' : '?after=' + cursor, signal);
        if (!data || signal?.aborted) return;
        newest.current = data.messages.at(-1)?.id ?? cursor ?? 0;
        if (cursor === null) setOlder(data.more);
        more = cursor !== null && data.more;
      } while (more);
      setLoading(false);
    } catch {
      if (!signal?.aborted && newest.current === null) setLoading(false);
    } finally {
      polling.current = false;
    }
  }, [readPage]);

  useEffect(() => {
    const controller = new AbortController();
    const poll = () => { void refresh(controller.signal); };
    poll();
    const timer = window.setInterval(poll, 5000);
    window.addEventListener('focus', poll);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', poll);
    };
  }, [refresh]);

  const loadOlder = async () => {
    if (loadingOlder || !messages.length) return;
    setLoadingOlder(true);
    setError('');
    try {
      const page = await readPage('?before=' + messages[0].id);
      if (page) setOlder(page.more);
    } catch {
      setError('Could not load older messages. Try again.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || revoked.current || readOnly || !draft.trim()) return;
    submitting.current = true;
    const payload = retry ?? { body: draft, key: crypto.randomUUID() };
    setSending(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (response.status === 404 || response.status === 401) {
        revoke();
        return;
      }
      if (revoked.current) return;
      if (!response.ok) {
        const data = await response.json() as { error?: string };
        setError(data.error ?? 'Could not send the message.');
        if (response.status >= 500) setRetry(payload);
        else setRetry(null);
        if (response.status === 409) void refresh();
        return;
      }
      setRetry(null);
      setDraft('');
      void refresh();
    } catch {
      if (!revoked.current) {
        setRetry(payload);
        setError('Delivery is unconfirmed. Retry to send the same message.');
      }
    } finally {
      submitting.current = false;
      setSending(false);
    }
  };

  return <section className="room-panel room-chat" aria-labelledby="conversation-heading">
    <h2 id="conversation-heading">{t('Conversation')}</h2>
    {unavailable ? <p role="alert">{t("You no longer have access to this conversation.")}</p> : <>
      {readOnly && <p>{t("This room is read-only.")}</p>}
      {older && <button type="button" className="button secondary" onClick={loadOlder} disabled={loadingOlder}>
        {loadingOlder ? t("Loading…") : t("Load older messages")}
      </button>}
      {messages.length ? <ol className="chat-messages" ref={list} tabIndex={0} aria-label={t("Job room messages")}>
        {messages.map(message => <li key={message.id}>
          <div className="notification-meta"><strong>{message.senderName}</strong><span>{t(message.senderRole)}</span>
            <time dateTime={message.sentAt}>{formatAttendanceTime(message.sentAt, language)}</time>
          </div>
          <p>{message.body}</p>
        </li>)}
      </ol> : <p>{loading ? t("Loading conversation…") : newest.current === null ? t("Waiting to connect to the conversation…") : t("No messages yet.")}</p>}
      {error && <p role="alert" className="alert">{t(error)}</p>}
      {!readOnly && <form className="chat-compose" onSubmit={send}>
        <label>{t('Message')}<textarea rows={3} maxLength={2000} required value={draft} readOnly={sending || !!retry}
          onChange={event => setDraft(event.target.value)} /></label>
        <button className="button primary" disabled={sending || !draft.trim()}>
          {sending ? t("Sending…") : retry ? t("Retry send") : t('Send message')}
        </button>
      </form>}
    </>}
  </section>;
}
