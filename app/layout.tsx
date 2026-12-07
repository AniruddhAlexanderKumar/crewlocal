import type { Metadata } from 'next';
import { getLanguage } from '../lib/language-server';
import { LanguagePicker } from './language-picker';
import './style.css';

export const metadata: Metadata = {
  title: 'CrewLocal | Jamshedpur staffing',
  description: 'A local job and crew workspace for Jamshedpur.',
};
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getLanguage();
  return <html lang={language ?? 'en'} dir={language === 'ur' ? 'rtl' : 'ltr'}>
    <body>
      {language ? <>{children}<LanguagePicker language={language} /></> : <LanguagePicker />}
    </body>
  </html>;
}
