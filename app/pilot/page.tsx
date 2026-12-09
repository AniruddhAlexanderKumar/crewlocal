import { getTranslator } from '../../lib/language-server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requireAccount } from '../../lib/session';
import { listApplicants, listJobs, roleNeedsReplacement, shiftIsUpcoming, type Job } from '../../lib/db';
import { db } from '../../lib/database.mjs';
import { operatorIssues, pendingCancellations } from '../../lib/pilot';
import { RoleFacts, Shell, ShiftTime } from '../ui';

const endpoint = '/api/pilot';

async function JobScope({ job }: { job: Job }) {
  const t = await getTranslator();
  return <>
    <p>{job.description}</p><p>{job.area}</p>
    {job.shifts.map(shift => <div className="shift-group" key={shift.id}>
      <strong>{shift.name}{shift.cancelledAt ? t("· Cancelled") : ''}</strong><ShiftTime shift={shift} />
      {shift.roles.map(role => <div key={role.id}>{role.name} · {role.needed} {t("planned")}<RoleFacts role={role} /></div>)}
    </div>)}
  </>;
}

export default async function PilotDesk({ searchParams }: { searchParams: Promise<{ error?: string; status?: string }> }) {
  const t = await getTranslator();
  const account = await requireAccount();
  if (account.role !== 'Operator') notFound();
  const { error, status } = await searchParams;
  const businesses = listJobs(account);
  const pending = businesses.filter(job => job.reviewStatus === 'pending');
  const requests = new Map(pendingCancellations(account).map(request => [request.job, request]));
  const applicants = listApplicants(account);
  const issues = operatorIssues(account);
  const staffing = businesses.filter(job => job.reviewStatus === 'approved').flatMap(job =>
    job.shifts.filter(shiftIsUpcoming).flatMap(shift => shift.roles.filter(role => role.confirmed < role.needed)
      .map(role => ({ job, shift, role, replacement: roleNeedsReplacement(role) }))))
    .sort((a, b) => Number(b.replacement) - Number(a.replacement) || a.shift.starts.localeCompare(b.shift.starts));
  const attendance = businesses.filter(job => job.reviewStatus === 'approved').flatMap(job =>
    job.shifts.filter(shift => !shift.cancelledAt && !shift.closedAt && !shiftIsUpcoming(shift)).map(shift => ({ job, shift })));
  const settlements = db().prepare(`SELECT jobs.id, jobs.title, settlements.needsReview FROM settlements
    JOIN jobs ON jobs.id = settlements.job WHERE settlements.finalizedAt IS NULL ORDER BY jobs.id DESC`).all() as { id: number; title: string; needsReview: number }[];
  const resolved = status === 'resolved';
  return <Shell account={account} current="pilot">
    <div className="form-heading"><h1>{t('Pilot desk')}</h1><p>{t("Review new jobs, handle cancellations, and resolve private reports.")}</p></div>
    <nav className="filters" aria-label={t("Pilot desk sections")}><Link href="/pilot/status">{t('Launch status')}</Link><a href="#review">{t("Job review")}</a><a href="#staffing">{t("Staffing gaps")}</a><a href="#attendance">{t("Attendance")}</a><a href="#settlements">{t("Settlements")}</a><a href="#cancellations">{t("Cancellations")}</a><a href="#issues">{t("Issues")}</a></nav>
    {error && <p className="alert" role="alert">{t(error)}</p>}
    <section className="job-section" id="review"><h2>{t("Job review queue")}</h2>
      {!pending.length && <p>{t("No jobs awaiting review.")}</p>}
      {pending.map(job => <article className="room-panel money-panel" key={job.id} id={'review-' + job.id}>
        <h3>{job.title}</h3><p>{t("Awaiting approval before workers can apply.")}</p><JobScope job={job} />
        <form className="job-form" method="post" action={endpoint}>
          <input type="hidden" name="action" value="review" /><input type="hidden" name="job" value={job.id} />
          <input type="hidden" name="version" value={job.reviewVersion} />
          <label>{t("Decision")}<select name="decision"><option value="approved">{t("Approve and publish")}</option>
            <option value="changes">{t("Request changes")}</option><option value="declined">{t("Decline")}</option></select></label>
          <label>{t("Reason for returning or declining")}<textarea name="reason" maxLength={500} rows={2} /></label>
          <button className="button primary">{t("Save decision")}</button>
        </form>
      </article>)}
    </section>
    <section className="job-section" id="staffing"><h2>{t("Staffing gaps")}</h2>
      {!staffing.length && <p>{t("No upcoming shifts need workers.")}</p>}
      <ul className="desk-list">{staffing.map(({ job, shift, role, replacement }) => <li key={role.id}>
        <Link href={'/?job=' + job.id + '#role-' + role.id}>{job.title} · {shift.name} · {role.name}</Link>
        <p>{replacement ? t("Replacement needed ·") : ''}{role.confirmed} {t("of")} {role.needed} {t("confirmed ·")} {role.offered} {t("held")}</p>
        <ShiftTime shift={shift} />
      </li>)}</ul>
    </section>
    <section className="job-section" id="attendance"><h2>{t("Attendance and closeout")}</h2>
      {!attendance.length && <p>{t("No started shifts awaiting attendance or closeout.")}</p>}
      <ul className="desk-list">{attendance.map(({ job, shift }) => <li key={shift.id}>
        <Link href={'/attendance/' + job.id}>{job.title} · {shift.name}</Link>
        <p>{t("Shift started and attendance is still open.")}</p>
        <ShiftTime shift={shift} />
      </li>)}</ul>
    </section>
    <section className="job-section" id="settlements"><h2>{t("Settlements to review")}</h2>
      {!settlements.length && <p>{t("No draft settlements to review.")}</p>}
      <ul className="desk-list">{settlements.map(item => <li key={item.id}>
        <Link href={'/settlements/' + item.id}>{item.title}</Link>
        <p>{item.needsReview ? t("Attendance changed. Review the totals before finalizing.") : t("Draft is ready for operator review.")}</p>
      </li>)}</ul>
    </section>
    <section className="job-section" id="cancellations"><h2>{t("Cancellations")}</h2>
      {!requests.size && <p>{t("No customer cancellation requests.")}</p>}
      {businesses.filter(job => requests.has(job.id) || (job.reviewStatus !== 'declined' && job.shifts.some(shiftIsUpcoming)))
        .sort((a, b) => Number(requests.has(b.id)) - Number(requests.has(a.id))).map(job => {
          const request = requests.get(job.id);
          const upcoming = job.shifts.filter(shiftIsUpcoming);
          return <details className="room-panel money-panel" key={job.id} open={!!request}>
            <summary>{job.title}{request ? t("· Customer requested cancellation") : ''}</summary>
            {request && <p className="reporting">{request.reason}</p>}
            {upcoming.map(shift => <div className="shift-group" key={shift.id}>
              <strong>{shift.name}</strong><ShiftTime shift={shift} />
              {shift.roles.map(role => {
                const crew = applicants.filter(item => item.requirement === role.id && item.status === 'confirmed');
                return <div key={role.id}>{role.name} · {role.confirmed} {t("confirmed ·")} {role.offered} {t("held")} {crew.length > 0 && <p>{crew.map(item => item.profile.displayName).join(', ')}</p>}
                </div>;
              })}
            </div>)}
            <form className="job-form" method="post" action={endpoint}>
              <input type="hidden" name="job" value={job.id} />
              {upcoming.length > 0 && <label>{t("Shifts to cancel")}<select name="shift" defaultValue="">
                <option value="" disabled>{t("Choose a shift")}</option><option value="all">{t("All remaining upcoming shifts")}</option>
                {job.reviewStatus === 'approved' && upcoming.map(shift => <option value={shift.id} key={shift.id}>{shift.name}</option>)}
              </select></label>}
              <label>{t("Reason")}<textarea name="reason" required maxLength={500} rows={2} /></label>
              <div className="responses">{upcoming.length > 0 && <button name="action" value="cancel-shifts" className="button primary">{t("Confirm cancellation")}</button>}
                {request && <button name="action" value="dismiss-cancellation" className="button secondary">{t("Keep shifts")}</button>}</div>
            </form>
          </details>;
        })}
    </section>
    <section className="job-section" id="issues"><h2>{t("Private issues")}</h2>
      <nav className="filters" aria-label={t("Issue status")}>
        <Link href="/pilot#issues" aria-current={!resolved ? 'page' : undefined}>{t("Open")}</Link>
        <Link href="/pilot?status=resolved#issues" aria-current={resolved ? 'page' : undefined}>{t("Resolved")}</Link>
      </nav>
      {!issues.some(item => !!item.resolvedAt === resolved) && <p>{t("No")} {resolved ? t("resolved") : t("open")} {t("issues.")}</p>}
      {issues.filter(item => !!item.resolvedAt === resolved).map(item => <article className="room-panel money-panel" key={item.id}>
        <h3>{item.title} · {t(item.category)}</h3><p>{t("Reported by")} {item.reporterName}</p><p className="reporting">{item.body}</p>
        <div className="responses">
          <Link href={'/attendance/' + item.job}>{t("Attendance records")}</Link>
          <Link href={'/settlements/' + item.job}>{t("Settlement")}</Link>
        </div>
        {resolved ? <><p>{t("Resolution ·")} {item.resolution}</p>{item.internalNote && <p>{t("Internal note ·")} {item.internalNote}</p>}</>
          : <form className="job-form" method="post" action={endpoint}>
            <input type="hidden" name="action" value="resolve-issue" /><input type="hidden" name="issue" value={item.id} />
            <label>{t("Resolution for reporter")}<textarea name="resolution" rows={3} required maxLength={2000} /></label>
            <label>{t("Internal note (optional)")}<textarea name="note" rows={2} maxLength={2000} /></label>
            <button className="button primary">{t("Resolve issue")}</button>
          </form>}
      </article>)}
    </section>
  </Shell>;
}
