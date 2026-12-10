import { CrewLink } from './crew-transition';
import { operatorContact, shareJob } from '../lib/whatsapp';
import { getTranslator } from '../lib/language-server';
import { Landing } from './landing';
import { cancellationResponses, pendingCancellations } from '../lib/pilot';
import { workerSettlementJobs } from '../lib/settlements';
import Link from 'next/link';
import { BriefcaseBusiness, CheckCheck, ClipboardList, LockKeyhole, Plus, UsersRound } from 'lucide-react';
import { jobCompleted, crewReady, getWorkerProfile, roleNeedsReplacement, shiftIsUpcoming, staffingOpen, listApplicants, listApplications, listJobs, operatorInstructions, slotsAvailable, type Applicant, type Job, type Requirement } from '../lib/db';
import { jobCategories } from '../lib/jobs';
import { activeAccount } from '../lib/session';
import { AttendanceRecord, AttendanceTotals } from './attendance-ui';
import { Action, JobCard, RoleFacts, RoomLink, Shell, ShiftTime } from './ui';

const states = {
  interested: 'Interested',
  offered: 'Offer received',
  confirmed: 'Confirmed',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  expired: 'Offer expired',
  cancelled: 'Cancelled',
};

async function OperatorRole({ job, role, applications, upcoming }: { job: Job; role: Requirement; applications: Applicant[]; upcoming: boolean }) {
  const t = await getTranslator();
  const available = slotsAvailable(role);
  return <>
    <div className="operator-counts">{upcoming ? available + ' ' + t('available') : t("Staffing ended")} · {role.offered} {t("outstanding")} {role.offered === 1 ? t("offer") : t("offers")}</div>
    <div className="applicants">
      {applications.length === 0 && <p>{t("No interested workers yet.")}</p>}
      {applications.map(application => <div className="applicant" key={application.worker}>
        <div><strong>{application.profile.displayName}</strong><small>
          {application.status === 'offered' ? t("Offer outstanding") : t(states[application.status])}
        </small>
          {application.profile.workArea && <p><strong>{t("Work area")}</strong> {application.profile.workArea}</p>}
          {application.profile.categories.length > 0 && <p><strong>{t("Preferred categories")}</strong> {application.profile.categories.map(t).join(', ')}</p>}
          {application.profile.skills && <p><strong>{t("Skills")}</strong> {application.profile.skills}</p>}
          {application.profile.experience && <p><strong>{t("Experience")}</strong> {application.profile.experience}</p>}
        </div>
        {application.status === 'interested' && upcoming && available > 0 && <Action name="offer" job={job.id} requirement={role.id} worker={application.worker}>{t("Offer slot")}</Action>}
      </div>)}
    </div>
  </>;
}

async function OperatorReporting({ job, instructions }: { job: Job; instructions: string }) {
  const t = await getTranslator();
  return <>
    <form method="post" action="/api/action" className="instructions">
      <input type="hidden" name="action" value="instructions" /><input type="hidden" name="job" value={job.id} />
      <label htmlFor={'instructions-' + job.id}>{t("Reporting instructions")}</label>
      <textarea id={'instructions-' + job.id} name="instructions" rows={2} maxLength={2000} defaultValue={instructions} placeholder={t("Meeting point and arrival instructions")} />
      <button className="button secondary">{t("Save instructions")}</button>
    </form>
    <Link className="button secondary" href={'/attendance/' + job.id}>{t("Manage attendance")}</Link>
    {job.room && <RoomLink job={job} />}
  </>;
}

async function FeedFilters({ areas, area, category, date }: { areas: string[]; area: string; category: string; date: string }) {
  const t = await getTranslator();
  return <form className="feed-filters" method="get" action="/" aria-label={t("Filter shifts")}>
    <label>{t("Area")}<select name="area" defaultValue={area}><option value="">{t("All areas")}</option>
      {areas.map(option => <option key={option}>{option}</option>)}
    </select></label>
    <label>{t("Category")}<select name="category" defaultValue={category}><option value="">{t("All categories")}</option>
      {jobCategories.map(option => <option key={option}>{option}</option>)}
    </select></label>
    <label>{t("Shift start date (IST)")}<input name="date" type="date" defaultValue={date} /></label>
    <div className="filter-actions"><button className="button primary">{t("Filter shifts")}</button>
      {(area || category || date) && <Link className="button secondary" href="/">{t("Clear")}</Link>}
    </div>
  </form>;
}

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const account = await activeAccount();
  if (!account) return <Landing />;
  const t = await getTranslator();
  const query = await searchParams;
  const param = (name: string) => typeof query[name] === 'string' ? query[name] : '';
  const [view, filter, error, area, category, date] = ['view', 'filter', 'error', 'area', 'category', 'date'].map(param);
  const customer = account.role === 'Customer';
  const whatsapp = customer ? operatorContact() : undefined;
  const worker = account.role === 'Worker';
  const rooms = view === 'rooms';
  const myApplications = worker && view === 'applications';
  const jobs = listJobs(account);
  const feed = worker && !rooms && !myApplications;
  const profile = feed ? getWorkerProfile(account) : undefined;
  const applications = listApplications(account);
  const applicants = rooms ? [] : listApplicants(account);
  const cancellationJobs = new Set(customer ? pendingCancellations(account).map(request => request.job) : []);
  const responses = new Map(cancellationResponses(account).map(item => [item.job, item.resolution]));
  const payouts = myApplications ? workerSettlementJobs(account) : new Set<number>();
  const instructions = rooms ? undefined : operatorInstructions(account);
  const areas = feed ? [...new Set(jobs.filter(staffingOpen).map(job => job.area))].sort((a, b) => a.localeCompare(b)) : [];
  const ownApplications = new Map(applications.map(application => [application.requirement, application]));
  const myJobs = new Set(applications.map(application => application.job));
  const myRooms = new Set(applications.filter(application => application.status === 'confirmed').map(application => application.job));
  const matchesDate = (starts: string) => !date || starts.slice(0, 10) === date;
  const showsOpening = (role: Requirement) => role.confirmed < role.needed && ownApplications.get(role.id)?.status !== 'confirmed';
  const operator = account.role === 'Operator';
  const detail = operator && /^\d+$/.test(param('job'));
  const pendingOffers = applications.filter(application => application.status === 'offered');
  const visible = jobs.filter(job => {
    if (detail) return String(job.id) === param('job');
    if (rooms) return !!job.room && (customer || account.role === 'Operator' || myRooms.has(job.id));
    if (myApplications) return myJobs.has(job.id);
    if (feed) return (!area || job.area.toLowerCase() === area.toLowerCase()) &&
      (!category || job.category === category) &&
      job.shifts.some(shift => shiftIsUpcoming(shift) && matchesDate(shift.starts) && shift.roles.some(showsOpening));
    if (filter === 'staffing') return staffingOpen(job);
    if (filter === 'ready') return crewReady(job);
    return true;
  });
  const title = t(rooms ? 'Job rooms' : myApplications ? 'My applications' : customer ? 'My jobs' : worker ? 'Browse jobs' : 'Staffing desk');

  return <Shell account={account} current={rooms ? 'rooms' : myApplications ? 'applications' : 'jobs'}>
    {customer && param('saved') === '1' && <p className="notice" role="status">{t("Job saved. Follow its status in My jobs.")}</p>}
    {myApplications && param('withdrawn') === '1' && <p className="notice" role="status">{t("Assignment withdrawn. The operator can arrange a replacement.")}</p>}
    {error && <p role="alert" className="alert">{t(error)}</p>}
    {detail && <Link href="/pilot">{t("Back to Pilot desk")}</Link>}
    {!detail && !rooms && !myApplications && <section className="hero">
      <div className="hero-content">
        <h1>{customer ? t("Your staffing dashboard") : worker ? t("Find your next shift") : t("Manage job staffing")}</h1>
        <p>{customer ? t("Post jobs and track your crew from interest to confirmation.") : worker ? t("Browse local jobs, express interest and respond to offers.") : t("Review applicants, offer slots and get crews ready for their shifts.")}</p>
        {customer && <CrewLink href="/post" className="button hero-button"><Plus size={19} /> {t('Post a job')}</CrewLink>}
      </div>
    </section>}
    {customer && !rooms && <div className="metrics">
      <div><span className="metric-icon violet"><BriefcaseBusiness size={21}/></span><div><span>{t("Total jobs")}</span><strong>{jobs.length}</strong></div></div>
      <div><span className="metric-icon amber"><UsersRound size={21}/></span><div><span>{t("Staffing open")}</span><strong>{jobs.filter(staffingOpen).length}</strong></div></div>
      <div><span className="metric-icon green"><CheckCheck size={21}/></span><div><span>{t("Crews ready")}</span><strong>{jobs.filter(crewReady).length}</strong></div></div>
    </div>}
    {!rooms && !myApplications && <>
      {account.role === 'Operator' && jobs.some(job => job.reviewStatus === 'pending') &&
        <Link className="button primary" href="/pilot#review">{t("Review")} {jobs.filter(job => job.reviewStatus === 'pending').length} {t("pending jobs")}</Link>}
      {feed && !profile && <Link className="button secondary" href="/profile">{t("Complete your profile to apply")}</Link>}
      {feed && pendingOffers.length > 0 &&
        <Link className="button primary" href="/?view=applications">{t("Respond to")} {pendingOffers.length} {pendingOffers.length === 1 ? t("offer") : t("offers")}</Link>}
    </>}
    {myApplications && pendingOffers.length > 0 && <section className="room-panel offer-summary">
      <h2>{t("Offers to respond to")}</h2>
      {pendingOffers.map(offer => {
        const job = jobs.find(item => item.id === offer.job);
        const shift = job?.shifts.find(item => item.roles.some(role => role.id === offer.requirement));
        const role = shift?.roles.find(item => item.id === offer.requirement);
        if (!shift || !job || !role) return null;
        return <div key={offer.requirement}>
          <Link href={'#assignment-' + offer.requirement}>{job.title} · {role.name}</Link>
          <ShiftTime shift={shift} />
        </div>;
      })}
    </section>}
    <section className="job-section" aria-labelledby="jobs-heading">
      <div className="section-header">
        <div>{rooms || myApplications ? <h1 id="jobs-heading">{title}</h1> : <h2 id="jobs-heading">{title}</h2>}
          <p>{rooms ? t("Reporting details and rosters for your confirmed crews.") : myApplications ? t("Track interest, offers and confirmations.") : customer ? t("Track staffing progress and open ready job rooms.") : worker ? t("Available shifts across Jamshedpur.") : t("Review applicants and manage offers for each job.")}</p></div>
        {!worker && !rooms && !detail && <nav className="filters" aria-label={t("Filter jobs")}>
          {[['/', 'All jobs', ''], ['/?filter=staffing', 'Staffing', 'staffing'], ['/?filter=ready', 'Crew ready', 'ready']].map(([href, label, value]) =>
            <Link key={href} href={href!} aria-current={filter === value ? 'page' : undefined}>{t(label!)}</Link>)}
        </nav>}
      </div>
      {feed && <FeedFilters areas={areas} area={area} category={category} date={date} />}
      {visible.length === 0 && <div className="empty">{rooms ? <LockKeyhole /> : <ClipboardList />}<p>{rooms ? t("Your job rooms appear when a worker confirms.") : myApplications ? t("Your applications appear here after you express interest.") : worker ? area || category || date ? t("No shifts match these filters.") : t("No shifts are available right now.") : jobs.length ? t("No jobs match this filter.") : customer ? t("You haven’t posted any jobs yet.") : t("No staffing requests yet. New jobs will appear here.")}</p>{myApplications && <Link className="button primary" href="/">{t("Browse jobs")}</Link>}</div>}
      <div className="job-grid" data-view={detail ? "detail" : rooms ? "rooms" : "jobs"}>
        {visible.map(job => <JobCard key={job.id} job={job}>
          {account.role === 'Operator' && staffingOpen(job) && <a className="button secondary" href={shareJob(job.title, job.area)}>{t("Share job on WhatsApp")}</a>}
          {whatsapp && <a className="button secondary" href={whatsapp}>{t("Contact operator on WhatsApp")}</a>}
          {myApplications && job.room && myRooms.has(job.id) && <RoomLink job={job} />}
          {operator && !rooms && !detail && <Link href={'/?job=' + job.id}>{t("View booking details")}</Link>}
          {detail && <nav className="responses" aria-label={t("Job management")}>
            {job.reviewStatus === 'pending' ? <Link href={'/pilot#review-' + job.id}>{t("Review submission")}</Link> : <span>{t("Review decision recorded")}</span>}
            {job.reviewStatus === 'approved' && <Link href={'/attendance/' + job.id}>{t("Attendance and closeout")}</Link>}
            {jobCompleted(job) && <Link href={'/settlements/' + job.id}>{t("Settlement")}</Link>}
          </nav>}
          {!rooms && job.shifts.map(shift => {
            const upcoming = job.reviewStatus === 'approved' && shiftIsUpcoming(shift);
            if (feed && (!upcoming || !matchesDate(shift.starts))) return null;
            const roles = shift.roles.filter(role => {
              if (myApplications) return ownApplications.has(role.id);
              if (feed) return showsOpening(role);
              return true;
            });
            if (!roles.length) return null;
            return <section className="shift-group" key={shift.id}>
              <h4>{shift.name}</h4>
              <ShiftTime shift={shift} />
              {shift.cancelledAt && <span className="badge open">{t("Shift cancelled")}</span>}
              {shift.cancelledAt && customer && <p>{shift.cancellationReason}</p>}
              {shift.closedAt && <span className="badge ready">{t("Shift closed")}</span>}
              {roles.map(role => {
                const application = ownApplications.get(role.id);
                const available = slotsAvailable(role);
                const availability = available > 0 ? available + ' ' + t(available === 1 ? 'slot available' : 'slots available')
                  : role.confirmed === role.needed ? t('Role filled') : t('Slots currently held');
                return <div className="role-group" id={myApplications ? 'assignment-' + role.id : operator ? 'role-' + role.id : undefined} key={role.id}>
                  <h5>{role.name}</h5>
                  {upcoming && roleNeedsReplacement(role) && <span className="badge open">{t("Replacement needed")}</span>}
                  <RoleFacts role={role} />
                  <p className="availability">{worker && upcoming ? availability : `${role.confirmed} ${t("of")} ${role.needed} ${t("confirmed")}`}</p>
                  {customer && !shift.cancelledAt && !shiftIsUpcoming(shift) && <AttendanceTotals role={role} />}
                  {operator && job.reviewStatus === 'approved' && <OperatorRole job={job} role={role} upcoming={upcoming}
                    applications={applicants.filter(application => application.requirement === role.id)} />}
                  {application && <strong className="application-status">{t(states[application.status])}</strong>}
                  {feed && !application && (available === 0
                    ? <button className="button secondary" disabled>{t("I’m interested")}</button>
                    : profile ? <Action name="apply" job={job.id} requirement={role.id}>{t("I’m interested")}</Action>
                      : <Link className="button secondary" href="/profile">{t("Complete profile to apply")}</Link>)}
                  {myApplications && application?.status === 'confirmed' && !upcoming && <AttendanceRecord record={application.attendance} />}
                  {myApplications && application?.status === 'confirmed' && (upcoming
                    ? <details className="withdrawal">
                      <summary>{t("Withdraw from assignment")}</summary>
                      <p><strong>{job.title}</strong> · {role.name} · {shift.name}</p>
                      <ShiftTime shift={shift} />
                      <p>{t("This releases your slot for this assignment.")}</p>
                      <Action name="withdraw" job={job.id} requirement={role.id} variant="secondary">{t("Confirm withdrawal")}</Action>
                    </details>
                    : <p className="availability">{t("This shift has started. Contact the operator for help.")}</p>)}
                  {feed && application?.status === 'offered' && <Link className="button primary" href={'/?view=applications#assignment-' + role.id}>{t("Respond to offer")}</Link>}
                  {myApplications && upcoming && application?.status === 'offered' && <div className="responses">
                    <Action name="confirm" job={job.id} requirement={role.id}>{t("Accept offer")}</Action>
                    <Action name="decline" job={job.id} requirement={role.id} variant="secondary">{t("Decline")}</Action>
                  </div>}
                </div>;
              })}
            </section>;
          })}
          {!rooms && customer && <>
            {job.reviewStatus === 'approved' && <p className="availability">{jobCompleted(job)
              ? t("Shifts are closed. Open your bill for the settlement status.")
              : job.room ? t("Open the job room for reporting details and the current roster.")
              : staffingOpen(job) ? t("The operator will offer slots and track confirmations. The room opens when the first worker confirms.")
              : t("The operator will record attendance and close the shifts.")}</p>}
            {job.reviewReason && <p>{job.reviewReason}</p>}
            {job.reviewStatus === 'pending' && <p>{t("The operator will review your job before workers can see it.")}</p>}
            {job.reviewStatus === 'changes' && <CrewLink className="button secondary" href={'/post?edit=' + job.id}>{t("Revise and resubmit")}</CrewLink>}
            {cancellationJobs.has(job.id) ? <p>{t("Cancellation requested. The operator will review the affected shifts.")}</p> :
              job.reviewStatus !== 'declined' && job.shifts.some(shiftIsUpcoming) && <details className="withdrawal">
                <summary>{t("Request cancellation")}</summary>
                <form className="job-form" action="/api/pilot" method="post">
                  <input type="hidden" name="action" value="request-cancellation" /><input type="hidden" name="job" value={job.id} />
                  <label>{t("Reason (optional)")}<textarea name="reason" maxLength={500} rows={2} /></label>
                  <button className="button secondary">{t("Send cancellation request")}</button>
                </form>
              </details>}
            {responses.has(job.id) && <p>{t("Cancellation request reviewed ·")} {responses.get(job.id)}</p>}
            <Link href={'/issues?job=' + job.id}>{t("Report a job issue")}</Link>
          </>}
          {!rooms && myApplications && applications.some(item => item.job === job.id && ['confirmed','withdrawn','cancelled'].includes(item.status)) &&
            <Link href={'/issues?job=' + job.id}>{t("Report a job issue")}</Link>}
          {!rooms && ((jobCompleted(job) && (customer || account.role === 'Operator')) || payouts.has(job.id)) &&
            <Link className="button secondary" href={'/settlements/' + job.id}>
              {customer ? t("View bill") : worker ? t("View my payouts") : t("Review settlement")}
            </Link>}
          {job.room && (rooms || customer || (!myApplications && myRooms.has(job.id))) && <RoomLink job={job} />}
          {!rooms && account.role === 'Operator' && job.reviewStatus === 'approved' && <OperatorReporting job={job} instructions={instructions?.get(job.id) ?? ''} />}
        </JobCard>)}
      </div>
    </section>
  </Shell>;
}
