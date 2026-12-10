import type { Metadata, Viewport } from 'next';
import { LanguageProvider } from './client-language';
import { translate } from '../lib/languages';
import { getLanguage } from '../lib/language-server';
import { LanguagePicker } from './language-picker';
import { InstallControl, InstallProvider } from './install-control';
import { CrewTransition } from './crew-transition';
import './style.css';

export async function generateMetadata(): Promise<Metadata> {
  const language = await getLanguage() ?? 'en';
  return {
    icons: { icon: '/crew-mark.svg', apple: '/app-icons/192.png' },
    title: translate(language, 'The Crew People | Jamshedpur staffing'),
    description: translate(language, 'A local job and crew workspace for Jamshedpur.'),
  };
}
export const viewport: Viewport = { themeColor: '#121319' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getLanguage() ?? "en";
  return <html lang={language}>
    <body>
      <LanguageProvider language={language}><InstallProvider>{children}<CrewTransition /><div className="workspace-language"><LanguagePicker language={language} /></div><div className="install-control"><InstallControl /></div></InstallProvider></LanguageProvider>
    </body>
  </html>;
}
