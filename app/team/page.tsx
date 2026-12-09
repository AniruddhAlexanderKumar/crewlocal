
import { getTranslator } from "../../lib/language-server";
import type { Metadata } from 'next';
import { getLanguage } from '../../lib/language-server';
import { PublicHeader } from '../public-header';
import '../landing.css';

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
            </div>
          </li>
          <li>
            <img className="landing-founder-photo" src="/landing/alok-viraj-jha.png" alt="Alok Viraj Jha" width={160} height={160} loading="eager" decoding="async" />
            <div>
              <h3>Alok Viraj Jha</h3>
              <p>{t("Founder, Chief Marketing Officer, Chief Outreach Officer")}</p>
            </div>
          </li>
        </ul>
      </section>
    </main>
  </div>;
}
