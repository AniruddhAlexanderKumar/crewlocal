import { Brand } from './brand';
import Link from 'next/link';
import { translate, type Language } from '../lib/languages';
import { LanguagePicker } from './language-picker';

export function PublicHeader({ language, current }: { language: Language; current?: 'team' }) {
  const t = (label: string) => translate(language, label);
  return (
    <header className="landing-nav landing-track">
      <Brand publicHeader />
      <nav aria-label={t("Main navigation")}>
        <Link className="landing-sign-in" href="/team" aria-current={current === 'team' ? 'page' : undefined}>{t("Team")}</Link>
        <LanguagePicker language={language} compact />
        <Link className="landing-sign-in" href="/sign-in">{t('Sign in')}</Link>
        <Link className="landing-pill" href="/sign-up">{language === 'en' ? t("Get started") : t('Create an account')}</Link>
      </nav>
    </header>
  );
}
