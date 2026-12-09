import { getLanguage, getTranslator } from '../../lib/language-server';
import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { requireAccount } from '../../lib/session';
import { issueCategories, myIssues, reportableJobs } from '../../lib/pilot';
import { formatAttendanceTime } from '../../lib/attendance';
import { Shell } from '../ui';

export default async function Issues({ searchParams }: { searchParams: Promise<{ job?: string; error?: string }> }) {
  const t = await getTranslator();
  const language = await getLanguage();
  const account = await requireAccount();
  if (account.role === 'Operator') redirect('/pilot#issues');
  const { job, error } = await searchParams;
  const options = reportableJobs(account);
  const items = myIssues(account);
  return <Shell account={account} current="issues">
    <div className="form-heading"><h1>{t('My issues')}</h1><p>{t("Your reports and resolutions are private to you and the operator.")}</p></div>
    {error && <p className="alert" role="alert">{t(error)}</p>}
    {options.length > 0 && <form method="post" action="/api/pilot" className="job-form">
      <input type="hidden" name="action" value="report" /><input type="hidden" name="key" value={randomUUID()} />
      <label>{t("Job")}<select name="job" defaultValue={options.some(item => String(item.id) === job) ? job : ''} required>
        <option value="" disabled>{t("Choose a job")}</option>
        {options.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
      <label>{t("Issue category")}<select name="category">{issueCategories.map(category => <option key={category} value={category}>{t(category)}</option>)}</select></label>
      <label>{t("What happened?")}<textarea name="body" required maxLength={2000} rows={4} /></label>
      <button className="button primary">{t("Send private report")}</button>
    </form>}
    <section className="job-section"><h2>{t("Issue history")}</h2>
      {!items.length && <p>{t("No issues reported.")}</p>}
      {items.map(item => <article className="room-panel money-panel" id={'issue-' + item.id} key={item.id}>
        <h3>{item.title} · {t(item.category)}</h3>
        <span className={item.resolvedAt ? 'badge ready' : 'badge open'}>{item.resolvedAt ? t("Resolved") : t("Open")}</span>
        <time dateTime={item.createdAt}>{formatAttendanceTime(item.createdAt, language)}</time>
        <p className="reporting">{item.body}</p>
        {item.resolution && <div><strong>{t("Operator resolution")}</strong><p className="reporting">{item.resolution}</p></div>}
      </article>)}
    </section>
  </Shell>;
}
