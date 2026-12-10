
import { getTranslator } from "../../lib/language-server";
import type { Metadata } from 'next';
import { getLanguage } from '../../lib/language-server';
import { PublicHeader } from '../public-header';
import '../landing.css';

type Social = { platform: 'Instagram' | 'LinkedIn' | 'X'; href: string };

function SocialLinks({ name, links }: { name: string; links: Social[] }) {
  return <nav className="landing-socials" aria-label={`${name} social profiles`}>
    {links.map(({ platform, href }) => <a key={platform} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${name} on ${platform}`} title={platform}>
      <svg className={`landing-social-icon landing-social-${platform.toLowerCase()}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        {platform === 'Instagram' && <>
          <rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="17.7" cy="6.5" r="1.2" fill="currentColor" />
        </>}
        {platform === 'LinkedIn' && <path fill="currentColor" d="M5.2 3.5a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4ZM3.3 9.4h3.8v11.2H3.3V9.4Zm6.2 0h3.6v1.5h.1a4 4 0 0 1 3.6-2c3.9 0 4.6 2.5 4.6 5.8v5.9h-3.8v-5.2c0-1.2 0-2.9-1.8-2.9s-2.1 1.4-2.1 2.8v5.3H9.5V9.4Z" />}
        {platform === 'X' && <path fill="currentColor" d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.7 5.6 22H2.4l7.3-8.4L1.8 2h6.5l4.5 6.7L18.9 2Zm-1.1 17.9h1.7L7.3 4H5.5l12.3 15.9Z" />}
      </svg>
      <span>{platform}</span>
    </a>)}
  </nav>;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return { title: t('Team') + ' | The Crew People' };
}

export default async function Team() {
  const t = await getTranslator();
  const language = await getLanguage() ?? 'en';
  return <div className="crew-landing">
    <PublicHeader language={language} current="team" />
    <main className="landing-track">
      <div className="landing-team-heading"><h1>{t("Team")}</h1></div>
      <section className="landing-process" id="founders" aria-labelledby="founders-heading">
        <h2 id="founders-heading">{t("Founders")}</h2>
        <ul className="landing-founders">
          <li>
            <img className="landing-founder-photo" src="/landing/aniruddh-alexander-kumar.png" alt="Aniruddh Alexander Kumar" width={160} height={160} loading="eager" decoding="async" />
            <div>
              <h3>Aniruddh Alexander Kumar</h3>
              <p>{t("Founder, Chief Technology Officer")}</p>
              <SocialLinks name="Aniruddh Alexander Kumar" links={[
                { platform: 'Instagram', href: 'https://www.instagram.com/aniruddhalexanderkumar/' },
                { platform: 'LinkedIn', href: 'https://www.linkedin.com/in/aniruddh-alexander-kumar-7b86253a3/' },
                { platform: 'X', href: 'https://x.com/AniruddhAlexK' },
              ]} />
            </div>
          </li>
          <li>
            <img className="landing-founder-photo" src="/landing/alok-viraj-jha.png" alt="Alok Viraj Jha" width={160} height={160} loading="eager" decoding="async" />
            <div>
              <h3>Alok Viraj Jha</h3>
              <p>{t("Founder, Chief Marketing Officer, Chief Outreach Officer")}</p>
              <SocialLinks name="Alok Viraj Jha" links={[
                { platform: 'LinkedIn', href: 'https://www.linkedin.com/in/alok-kumar-jha-908693293/' },
                { platform: 'Instagram', href: 'https://www.instagram.com/veeraj.jha/' },
              ]} />
            </div>
          </li>
        </ul>
      </section>
    </main>
  </div>;
}
