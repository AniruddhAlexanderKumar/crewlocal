import Link from 'next/link';
import { translate, type Language } from '../lib/languages';
import { LanguagePicker } from './language-picker';

export function PublicHeader({ language, current }: { language: Language; current?: 'team' }) {
  const t = (label: string) => translate(language, label);
  return (
    <header className="landing-nav landing-track">
      <Link className="landing-brand" href="/">CrewLocal.</Link>
      <nav aria-label="Main navigation">
        <Link className="landing-sign-in" href="/team" aria-current={current === 'team' ? 'page' : undefined}>Team</Link>
        <LanguagePicker language={language} compact />
        <Link className="landing-sign-in" href="/sign-in">{t('Sign in')}</Link>
        <Link className="landing-pill" href="/sign-up">{language === 'en' ? 'Get started' : t('Create an account')}</Link>
      </nav>
    </header>
  );
}
