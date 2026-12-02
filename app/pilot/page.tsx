import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requireAccount } from '../../lib/session';
import { listApplicants, listJobs, shiftIsUpcoming, type Job } from '../../lib/db';
import { operatorIssues, pendingCancellations } from '../../lib/pilot';
import { RoleFacts, Shell, ShiftTime } from '../ui';

const endpoint = '/api/pilot';

function JobScope({ job }: { job: Job }) {
  return <>
    <p>{job.description}</p><p>{job.area}</p>
    {job.shifts.map(shift => <div className="shift-group" key={shift.id}>
      <strong>{shift.name}{shift.cancelledAt ? ' · Cancelled' : ''}</strong><ShiftTime shift={shift} />
      {shift.roles.map(role => <div key={role.id}>{role.name} · {role.needed} planned<RoleFacts role={role} /></div>)}
    </div>)}
  </>;
}

export default async function PilotDesk({ searchParams }: { searchParams: Promise<{ error?: string; status?: string }> }) {
  const account = await requireAccount();
  if (account.role !== 'Operator') notFound();
  const { error, status } = await searchParams;
  const businesses = listJobs(account);
  const pending = businesses.filter(job => job.reviewStatus === 'pending');
  const requests = new Map(pendingCancellations(account).map(request => [request.job, request]));
  const applicants = listApplicants(account);
  const issues = operatorIssues(account);
  const resolved = status === 'resolved';
  return <Shell account={account} current="pilot">
    <div className="form-heading"><h1>Pilot desk</h1><p>Review new jobs, handle cancellations, and resolve private reports.</p></div>
    <nav className="filters" aria-label="Pilot desk sections"><a href="#review">Job review</a><a href="#cancellations">Cancellations</a><a href="#issues">Issues</a></nav>
    {error && <p className="alert" role="alert">{error}</p>}
    <section className="job-section" id="review"><h2>Job review queue</h2>
      {!pending.length && <p>No jobs awaiting review.</p>}
      {pending.map(job => <article className="room-panel money-panel" key={job.id}>
        <h3>{job.title}</h3><JobScope job={job} />
        <form className="job-form" method="post" action={endpoint}>
          <input type="hidden" name="action" value="review" /><input type="hidden" name="job" value={job.id} />
          <input type="hidden" name="version" value={job.reviewVersion} />
          <label>Decision<select name="decision"><option value="approved">Approve and publish</option>
            <option value="changes">Request changes</option><option value="declined">Decline</option></select></label>
          <label>Reason for returning or declining<textarea name="reason" maxLength={500} rows={2} /></label>
          <button className="button primary">Save decision</button>
        </form>
      </article>)}
    </section>
    <section className="job-section" id="cancellations"><h2>Cancellations</h2>
      {!requests.size && <p>No customer cancellation requests.</p>}
      {businesses.filter(job => requests.has(job.id) || (job.reviewStatus !== 'declined' && job.shifts.some(shiftIsUpcoming)))
        .sort((a, b) => Number(requests.has(b.id)) - Number(requests.has(a.id))).map(job => {
          const request = requests.get(job.id);
          const upcoming = job.shifts.filter(shiftIsUpcoming);
          return <details className="room-panel money-panel" key={job.id} open={!!request}>
            <summary>{job.title}{request ? ' · Customer requested cancellation' : ''}</summary>
            {request && <p className="reporting">{request.reason}</p>}
            {upcoming.map(shift => <div className="shift-group" key={shift.id}>
              <strong>{shift.name}</strong><ShiftTime shift={shift} />
              {shift.roles.map(role => {
                const crew = applicants.filter(item => item.requirement === role.id && item.status === 'confirmed');
                return <div key={role.id}>{role.name} · {role.confirmed} confirmed · {role.offered} held
                  {crew.length > 0 && <p>{crew.map(item => item.profile.displayName).join(', ')}</p>}
                </div>;
              })}
            </div>)}
            <form className="job-form" method="post" action={endpoint}>
              <input type="hidden" name="job" value={job.id} />
              {upcoming.length > 0 && <label>Shifts to cancel<select name="shift" defaultValue="">
                <option value="" disabled>Choose a shift</option><option value="all">All remaining upcoming shifts</option>
                {job.reviewStatus === 'approved' && upcoming.map(shift => <option value={shift.id} key={shift.id}>{shift.name}</option>)}
              </select></label>}
              <label>Reason<textarea name="reason" required maxLength={500} rows={2} /></label>
              <div className="responses">{upcoming.length > 0 && <button name="action" value="cancel-shifts" className="button primary">Confirm cancellation</button>}
                {request && <button name="action" value="dismiss-cancellation" className="button secondary">Keep shifts</button>}</div>
            </form>
          </details>;
        })}
    </section>
    <section className="job-section" id="issues"><h2>Private issues</h2>
      <nav className="filters" aria-label="Issue status">
        <Link href="/pilot#issues" aria-current={!resolved ? 'page' : undefined}>Open</Link>
        <Link href="/pilot?status=resolved#issues" aria-current={resolved ? 'page' : undefined}>Resolved</Link>
      </nav>
      {!issues.some(item => !!item.resolvedAt === resolved) && <p>No {resolved ? 'resolved' : 'open'} issues.</p>}
      {issues.filter(item => !!item.resolvedAt === resolved).map(item => <article className="room-panel money-panel" key={item.id}>
        <h3>{item.title} · {item.category}</h3><p>Reported by {item.reporterName}</p><p className="reporting">{item.body}</p>
        <div className="responses">
          <Link href={'/attendance/' + item.job}>Attendance records</Link>
          <Link href={'/settlements/' + item.job}>Settlement</Link>
        </div>
        {resolved ? <><p>Resolution · {item.resolution}</p>{item.internalNote && <p>Internal note · {item.internalNote}</p>}</>
          : <form className="job-form" method="post" action={endpoint}>
            <input type="hidden" name="action" value="resolve-issue" /><input type="hidden" name="issue" value={item.id} />
            <label>Resolution for reporter<textarea name="resolution" rows={3} required maxLength={2000} /></label>
            <label>Internal note (optional)<textarea name="note" rows={2} maxLength={2000} /></label>
            <button className="button primary">Resolve issue</button>
          </form>}
      </article>)}
    </section>
  </Shell>;
}
