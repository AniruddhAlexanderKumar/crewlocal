import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, CalendarDays, PackageOpen, Store, UsersRound, MapPin, BadgeCheck, Clock3 } from 'lucide-react';
import { getLanguage } from '../lib/language-server';
import { translate } from '../lib/languages';
import { InstallControl } from './install-control';
import { PublicHeader } from './public-header';
import './landing.css';

const categories = [
  [CalendarDays, 'Event staffing'],
  [PackageOpen, 'Warehouse staff'],
  [Store, 'Retail staffing'],
  [UsersRound, 'General manpower'],
] as const;

const steps = [
  ['Tell us who you need', 'Enter the task, shift, crew size and pay. See the estimated total before you submit.'],
  ['Review applicants', 'A local operator reviews the job, then sends offers to workers who apply.'],
  ['Confirm your crew', 'Workers accept their shifts. Use your private job room for reporting details and updates.'],
];

export async function Landing() {
  const language = await getLanguage() ?? 'en';
  const t = (label: string) => translate(language, label);

  return <div className="crew-landing">
    <PublicHeader language={language} />
    <main className="landing-track">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <p className="landing-location">{t("Consider it staffed (with our crew)")}</p>
          <h1 id="landing-title">{<>{t("The right people.")}<br /><em>{t("Right when you need them.")}</em></>}</h1>
          <p>{t("Find local workers for your business, events and everyday staffing needs.")}</p>
          <div className="landing-actions">
            <Link className="landing-pill" href="/sign-up?role=customer">{t("Hire workers")} <ArrowUpRight size={17} aria-hidden="true" /></Link>
            <a className="landing-ghost" href="#find-work">{t("Find work")}</a>
          </div>
          <a className="landing-how" href="#how-it-works">{t('How it works')}</a>
          <ul className="landing-promise-list" aria-label={t("What to expect")}>
            <li><MapPin size={15} aria-hidden="true" />{t("Local opportunities")}</li>
            <li><BadgeCheck size={15} aria-hidden="true" />{t("Pay shown upfront")}</li>
            <li><Clock3 size={15} aria-hidden="true" />{t("Choose your shifts")}</li>
          </ul>
        </div>
        <div className="landing-hero-visual">
          <Image src="/landing/worker.webp" alt={t("Local worker at a warehouse")} fill priority sizes="(max-width: 760px) 100vw, 42vw" />
          <div className="landing-visual-note"><span>{t("People make the crew.")}</span><small>{t("Local work. Real people.")}</small></div>
        </div>
      </section>
      <section className="landing-process" aria-labelledby="staffing-types">
        <h2 id="staffing-types">{t("Whatever the job, find your crew.")}</h2>
        <ul className="landing-categories">
          {categories.map(([Icon, label]) => <li key={label}><Icon size={23} aria-hidden="true" />{t(label)}</li>)}
        </ul>
      </section>
      <section className="landing-process" id="how-it-works">
        <h2>{t("Staffing without the hassle.")}</h2>
        <ol className="landing-steps">
          {steps.map(([title, description]) => <li key={title}>
            <h3>{t(title)}</h3><p>{t(description)}</p>
          </li>)}
        </ol>
        <p className="landing-pricing"><strong>{t("How pricing works.")}</strong> {t("You set the pay per worker. Your estimate adds up the pay across roles and shifts, plus any operator fee shown before you submit.")}</p>
      </section>
      <section className="landing-process landing-worker" id="find-work">
        <div>
          <h2>{t("Find shifts close to home.")}</h2>
          <p>{t("Browse jobs by area and shift date. Check the hours and pay before you apply. If you receive an offer, you choose whether to accept it.")}</p>
        </div>
        <Link className="landing-pill" href="/sign-up?role=worker">{t("Join as a worker")} <ArrowUpRight size={16} aria-hidden="true" /></Link>
      </section>
    </main>
    <footer className="landing-footer landing-track"><span>The Crew People · {t("JAMSHEDPUR")}</span><div className="landing-actions"><InstallControl homepage /></div></footer>
  </div>;
}
