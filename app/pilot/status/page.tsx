import { getTranslator } from '../../../lib/language-server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '../../../lib/database.mjs';
import { listJobs, staffingOpen } from '../../../lib/db';
import { requireAccount } from '../../../lib/session';
import { transaction } from '../../../lib/transaction';
import { Shell } from '../../ui';

export default async function LaunchStatus() {
  const t = await getTranslator();
  const account = await requireAccount();
  if (account.role !== 'Operator') notFound();

  const counts = transaction(() => {
    const jobs = listJobs(account);
    return {
      operators: Number(db().prepare("SELECT COUNT(*) AS count FROM user WHERE role = 'Operator'").get()?.count),
      open: jobs.filter(staffingOpen).length,
      pending: jobs.filter(job => job.reviewStatus === 'pending').length,
    };
  }, 'read');

  return <Shell account={account} current="pilot">
    <div className="form-heading">
      <Link className="back-link" href="/pilot">{t('Pilot desk')}</Link>
      <h1>{t('Launch status')}</h1>
    </div>
    <section className="room-panel" aria-label={t("Launch counts")}>
      <dl className="money-totals">
        <div><dt>{t("Operator accounts")}</dt><dd>{counts.operators}</dd></div>
        <div><dt>{t("Jobs open for staffing")}</dt><dd>{counts.open}</dd></div>
        <div><dt>{t("Pending job approvals")}</dt><dd>{counts.pending}</dd></div>
      </dl>
    </section>
  </Shell>;
}
