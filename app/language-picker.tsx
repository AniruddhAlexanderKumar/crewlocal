'use client';

import { useTranslator } from "./client-language";

import { useRef, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { languageCookie, languages, translate, type Language } from '../lib/languages';

export function LanguagePicker({ language, compact = false }: { language: Language; compact?: boolean }) {
  const t = useTranslator();
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState(language);

  function apply() {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = languageCookie + '=' + choice + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure;
    location.reload();
  }

  const form = (
    <form onSubmit={event => { event.preventDefault(); apply(); }}>
      <div className="language-heading">
        <Globe2 size={24} aria-hidden="true" />
        <h2 id={compact ? "landing-language-title" : "language-title"}>{t("Choose your language")}</h2>
      </div>
      <fieldset className="language-options" aria-label={t("Language options")}>
        {languages.map(([code, local]) => <label key={code}>
          <input type="radio" name="language" value={code} checked={choice === code} onChange={() => setChoice(code)} />
          <span lang={code}>{local}</span>
        </label>)}
      </fieldset>
      <div className="language-actions">
        <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>{t("Cancel")}</button>
        <button className="button primary">{t("Continue")}</button>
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
