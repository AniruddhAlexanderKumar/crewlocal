'use client';

import { useRef, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { hasTranslations, languageCookie, languages, translate, type Language } from '../lib/languages';

export function LanguagePicker({ language }: { language?: Language }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<Language | undefined>(language);

  function apply() {
    if (!choice) return;
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = languageCookie + '=' + choice + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure;
    location.reload();
  }

  const form = (
    <form onSubmit={event => { event.preventDefault(); apply(); }}>
      <div className="language-heading">
        <Globe2 size={24} aria-hidden="true" />
        {language ? <h2 id="language-title">Choose your language</h2> : <h1>Choose your language</h1>}
        <p>अपनी भाषा चुनें · আপনার ভাষা বেছে নিন</p>
      </div>
      <fieldset className="language-options" aria-label="Language options">
        {languages.map(([code, local, english]) => <label key={code}>
          <input type="radio" name="language" value={code} checked={choice === code} onChange={() => setChoice(code)} />
          <span lang={code} dir={code === 'ur' ? 'rtl' : 'auto'}>{local}</span>
          {english !== local && <small>{english}</small>}
        </label>)}
      </fieldset>
      <p className="language-note">{choice && !hasTranslations(choice)
        ? 'CrewLocal will remember your choice. This language currently uses the English interface.'
        : 'Some screens and messages are still in English.'}</p>
      <div className="language-actions">
        {language && <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>Cancel</button>}
        <button className="button primary" disabled={!choice}>Continue</button>
      </div>
    </form>
  );

  if (!language) return <main className="language-entry" dir="ltr">
    <div className="language-dialog language-entry-panel">
      <p className="language-entry-brand">CrewLocal</p>
      {form}
    </div>
  </main>;

  return <>
    <button type="button" className="language-trigger" onClick={() => {
      setChoice(language);
      dialog.current?.showModal();
    }} aria-haspopup="dialog"><Globe2 size={17} aria-hidden="true" />{translate(language, 'Language')}</button>
    <dialog ref={dialog} className="language-dialog" dir="ltr" aria-labelledby="language-title">{form}</dialog>
  </>;
}
