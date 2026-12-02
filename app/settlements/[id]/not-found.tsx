import Link from 'next/link';

export default function SettlementUnavailable() {
  return <main className="missing">
    <h1>Settlement unavailable</h1>
    <p>Check that the job has closed and that you are signed in to the account associated with the bill or payout.</p>
    <Link href="/" className="button primary">Back to workspace</Link>
  </main>;
}
