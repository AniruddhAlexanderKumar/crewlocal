'use client';

import { useRef, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { hasTranslations, languageCookie, languages, translate, type Language } from '../lib/languages';

export function LanguagePicker({ language, compact = false }: { language: Language; compact?: boolean }) {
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
        <h2 id={compact ? "landing-language-title" : "language-title"}>Choose your language</h2>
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
        <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="button primary" disabled={!choice}>Continue</button>
      </div>
    </form>
  );

  return <>
    <button type="button" className={compact ? "landing-language landing-ghost" : "language-trigger"} aria-label={translate(language, "Language")} onClick={() => {
      setChoice(language);
      dialog.current?.showModal();
    }} aria-haspopup="dialog"><Globe2 size={17} aria-hidden="true" />{compact ? language.toUpperCase() + ' ▾' : translate(language, 'Language')}</button>
    <dialog ref={dialog} className="language-dialog" dir="ltr" aria-labelledby={compact ? "landing-language-title" : "language-title"}>{form}</dialog>
  </>;
}
