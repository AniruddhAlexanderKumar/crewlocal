import Link from 'next/link';
export default function NotFound() {
  return <main className="missing"><h1>Job room unavailable</h1><p>Rooms open for the posting customer, the operator and confirmed crew members once the crew is ready.</p><Link href="/" className="button primary">Back to workspace</Link></main>;
}
