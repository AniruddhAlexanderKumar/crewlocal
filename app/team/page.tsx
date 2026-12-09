import type { Metadata } from 'next';
import { getLanguage } from '../../lib/language-server';
import { PublicHeader } from '../public-header';
import '../landing.css';

export const metadata: Metadata = { title: 'Team | CrewLocal' };

export default async function Team() {
  const language = await getLanguage() ?? 'en';
  return <div className="crew-landing">
    <PublicHeader language={language} current="team" />
    <main className="landing-track">
      <div className="landing-team-heading"><h1>Team</h1></div>
      <section className="landing-process" id="founders" aria-labelledby="founders-heading">
        <h2 id="founders-heading">Founders</h2>
        <ul className="landing-founders">
          <li>
            <span className="landing-founder-avatar" aria-hidden="true">AAK</span>
            <div>
              <h3>Aniruddh Alexander Kumar</h3>
              <p>Founder, Chief Technology Officer</p>
            </div>
          </li>
          <li>
            <span className="landing-founder-avatar" aria-hidden="true">AVK</span>
            <div>
              <h3>Alok Viraj Kumar</h3>
              <p>Founder, Chief Marketing Officer, Chief Outreach Officer</p>
            </div>
          </li>
        </ul>
      </section>
    </main>
  </div>;
}
