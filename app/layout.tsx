import type { Metadata, Viewport } from 'next';
import { getLanguage } from '../lib/language-server';
import { LanguagePicker } from './language-picker';
import { InstallControl, InstallProvider } from './install-control';
import './style.css';

export const metadata: Metadata = {
  title: 'CrewLocal | Jamshedpur staffing',
  description: 'A local job and crew workspace for Jamshedpur.',
};
export const viewport: Viewport = { themeColor: '#271647' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getLanguage() ?? "en";
  return <html lang={language} dir={language === 'ur' ? 'rtl' : 'ltr'}>
    <body>
      <InstallProvider>{children}<div className="workspace-language"><LanguagePicker language={language} /></div><div className="install-control"><InstallControl /></div></InstallProvider>
    </body>
  </html>;
}
