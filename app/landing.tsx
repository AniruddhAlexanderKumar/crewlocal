import Link from 'next/link';
import { ArrowUpRight, CalendarDays, PackageOpen, Store, UsersRound } from 'lucide-react';
import { getLanguage } from '../lib/language-server';
import { landingIntro, translate } from '../lib/languages';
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
  const intro = landingIntro(language);

  return <div className="crew-landing">
    <PublicHeader language={language} />
    <main className="landing-track">
      <section className="landing-hero" aria-labelledby="landing-title">
        <p className="landing-location">BUILT FOR JAMSHEDPUR</p>
        <h1 id="landing-title">{intro?.[0] ?? <>The right people.<br />Right when you need them.</>}</h1>
        <p>{intro?.[1] ?? 'Find local workers for your business, events and everyday staffing needs.'}</p>
        <div className="landing-actions">
          <Link className="landing-pill" href="/sign-up?role=customer">Hire workers <ArrowUpRight size={17} aria-hidden="true" /></Link>
          <a className="landing-ghost" href="#find-work">Find work</a>
        </div>
        <a className="landing-how" href="#how-it-works">{t('How it works')}</a>
      </section>
      <section className="landing-process" aria-labelledby="staffing-types">
        <h2 id="staffing-types">Whatever the job, find your crew.</h2>
        <ul className="landing-categories">
          {categories.map(([Icon, label]) => <li key={label}><Icon size={23} aria-hidden="true" />{label}</li>)}
        </ul>
      </section>
      <section className="landing-process" id="how-it-works">
        <h2>Staffing without the hassle.</h2>
        <ol className="landing-steps">
          {steps.map(([title, description]) => <li key={title}>
            <h3>{title}</h3><p>{description}</p>
          </li>)}
        </ol>
        <p className="landing-pricing"><strong>How pricing works.</strong> You set the pay per worker. Your estimate adds up the pay across roles and shifts, plus any operator fee shown before you submit.</p>
      </section>
      <section className="landing-process landing-worker" id="find-work">
        <div>
          <h2>Find shifts close to home.</h2>
          <p>Browse jobs by area and shift date. Check the hours and pay before you apply. If you receive an offer, you choose whether to accept it.</p>
        </div>
        <Link className="landing-pill" href="/sign-up?role=worker">Join as a worker <ArrowUpRight size={16} aria-hidden="true" /></Link>
      </section>
    </main>
    <footer className="landing-footer landing-track"><span>CrewLocal · Jamshedpur</span><div className="landing-actions"><InstallControl homepage /></div></footer>
  </div>;
}
