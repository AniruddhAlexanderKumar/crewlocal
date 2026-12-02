import Link from 'next/link';

export default function PilotUnavailable() {
  return <main className="missing">
    <h1>Pilot desk unavailable</h1>
    <p>Only an operator can open the Pilot desk.</p>
    <Link href="/" className="button primary">Back to workspace</Link>
  </main>;
}
