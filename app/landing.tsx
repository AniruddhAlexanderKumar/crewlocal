import { landingIntro, translate } from '../lib/languages';
import { getLanguage } from '../lib/language-server';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowUpRight, Layers3 } from 'lucide-react';
import { FluidType } from '../components/ui/fluid-type';
import './landing.css';

const monochrome = ['#353535', '#eeeeee', '#505050', '#bfbfbf'];

const steps = [
  ['Post a job', 'Share the shift, location, crew size and pay. Your operator reviews it before it goes live.'],
  ['Find a shift', 'Browse local jobs, apply for shifts that fit and confirm an offer when you’re ready.'],
  ['Get the crew together', 'Confirmed crews get a private job room for reporting details and updates.'],
];

export async function Landing() {
  const language = await getLanguage() ?? 'en';
  const t = (label: string) => translate(language, label);
  const intro = landingIntro(language);
  return <div className="crew-landing">
    <header className="landing-nav landing-track">
      <Link className="landing-brand" href="/"><Layers3 size={24} aria-hidden="true" />CrewLocal</Link>
      <a className="landing-nav-guide" href="#how-it-works">{t('How it works')}</a>
      <nav aria-label="Account">
        <Link className="landing-ghost" href="/sign-in">{t('Sign in')}</Link>
        <Link className="landing-pill" href="/sign-up">{t('Create an account')} <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </nav>
    </header>
    <main className="landing-track">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <p className="landing-location">JAMSHEDPUR, JHARKHAND</p>
          <h1 id="landing-title">{intro?.[0] ?? <>Find local crews <br className="landing-desktop-break" />and <em>shifts.</em></>}</h1>
          <p>{intro?.[1] ?? 'Find people for your next job or pick up a shift close to home.'}</p>
          <div className="landing-actions">
            <Link className="landing-pill" href="/sign-up">{t('Create an account')} <ArrowUpRight size={17} aria-hidden="true" /></Link>
            <a href="#how-it-works">{t('How it works')} <ArrowDown size={15} aria-hidden="true" /></a>
          </div>
        </div>
        <div className="landing-gallery" aria-label="Scenes from local shift work">
          <div className="landing-photo landing-photo-loading">
            <Image src="/landing/loading.webp" alt="Crew unloading boxes at a delivery truck" fill sizes="(max-width: 720px) 48vw, 290px" priority />
          </div>
          <div className="landing-photo landing-photo-event">
            <Image src="/landing/event.webp" alt="Event crew setting up an outdoor venue" fill sizes="(max-width: 720px) 48vw, 290px" />
          </div>
          <div className="landing-photo landing-photo-worker">
            <Image src="/landing/worker.webp" alt="Logistics worker at a loading area" fill sizes="(max-width: 720px) 24vw, 155px" />
          </div>
        </div>
      </section>
      <section className="landing-process" id="how-it-works">
        <h2>From a job to <em>a crew.</em></h2>
        <div className="landing-steps">
          {steps.map(([title, description]) => <article key={title}>
            <h3>{t(title)}</h3><p>{description}</p>
          </article>)}
        </div>
      </section>
      <div className="landing-signature">
        <FluidType lines={['CrewLocal']} colors={monochrome} outline="rgba(238,238,238,0.8)" />
      </div>
    </main>
    <footer className="landing-footer landing-track"><span>CrewLocal · Jamshedpur</span><Link href="/sign-in">{t('Sign in')}</Link></footer>
  </div>;
}
