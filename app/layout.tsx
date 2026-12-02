import type { Metadata } from 'next';
import './style.css';

export const metadata: Metadata = {
  title: 'CrewLocal | Jamshedpur staffing',
  description: 'A local job and crew workspace for Jamshedpur.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
