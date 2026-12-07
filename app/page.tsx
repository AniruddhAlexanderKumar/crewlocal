import { FluidType } from '../components/ui/fluid-type';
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

function OperatorRole({ job, role, applications, upcoming }: { job: Job; role: Requirement; applications: Applicant[]; upcoming: boolean }) {
  const available = slotsAvailable(role);
  return <>
    <div className="operator-counts">{upcoming ? available + ' available' : 'Staffing ended'} · {role.offered} outstanding {role.offered === 1 ? 'offer' : 'offers'}</div>
    <div className="applicants">
      {applications.length === 0 && <p>No interested workers yet.</p>}
      {applications.map(application => <div className="applicant" key={application.worker}>
        <div><strong>{application.profile.displayName}</strong><small>
          {application.status === 'offered' ? 'Offer outstanding' : states[application.status]}
        </small>
          {application.profile.workArea && <p><strong>Work area</strong> {application.profile.workArea}</p>}
          {application.profile.categories.length > 0 && <p><strong>Preferred categories</strong> {application.profile.categories.join(', ')}</p>}
          {application.profile.skills && <p><strong>Skills</strong> {application.profile.skills}</p>}
          {application.profile.experience && <p><strong>Experience</strong> {application.profile.experience}</p>}
        </div>
        {application.status === 'interested' && upcoming && available > 0 && <Action name="offer" job={job.id} requirement={role.id} worker={application.worker}>Offer slot</Action>}
      </div>)}
    </div>
  </>;
}

function OperatorReporting({ job, instructions }: { job: Job; instructions: string }) {
  return <>
    <form method="post" action="/api/action" className="instructions">
      <input type="hidden" name="action" value="instructions" /><input type="hidden" name="job" value={job.id} />
      <label htmlFor={'instructions-' + job.id}>Reporting instructions</label>
      <textarea id={'instructions-' + job.id} name="instructions" rows={2} maxLength={2000} defaultValue={instructions} placeholder="Meeting point and arrival instructions" />
      <button className="button secondary">Save instructions</button>
    </form>
    <Link className="button secondary" href={'/attendance/' + job.id}>Manage attendance</Link>
    {job.room && <RoomLink job={job} />}
  </>;
}

function FeedFilters({ areas, area, category, date }: { areas: string[]; area: string; category: string; date: string }) {
  return <form className="feed-filters" method="get" action="/" aria-label="Filter shifts">
    <label>Area<select name="area" defaultValue={area}><option value="">All areas</option>
      {areas.map(option => <option key={option}>{option}</option>)}
    </select></label>
    <label>Category<select name="category" defaultValue={category}><option value="">All categories</option>
      {jobCategories.map(option => <option key={option}>{option}</option>)}
    </select></label>
    <label>Shift start date (IST)<input name="date" type="date" defaultValue={date} /></label>
    <div className="filter-actions"><button className="button primary">Filter shifts</button>
      {(area || category || date) && <Link className="button secondary" href="/">Clear</Link>}
    </div>
  </form>;
}

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const account = await activeAccount();
  if (!account) return <main className="landing">
    <FluidType lines={['CrewLocal']} colors={['#5531ba', '#a98bff', '#9345bf', '#ffb16e']} outline="rgba(237,224,255,0.8)" />
    <section className="welcome">
      <h1>Find local crews and shifts in Jamshedpur</h1>
      <p>Post a job or apply for a shift. The local operator reviews jobs and coordinates crews. Once the crew is ready, reporting details are shared in a private job room.</p>
      <div className="responses">
        <Link href="/sign-in" className="button primary">Sign in</Link>
        <Link href="/sign-up" className="button secondary">Create an account</Link>
      </div>
    </section>
  </main>;
  const query = await searchParams;
  const param = (name: string) => typeof query[name] === 'string' ? query[name] : '';
  const [view, filter, error, area, category, date] = ['view', 'filter', 'error', 'area', 'category', 'date'].map(param);
  const customer = account.role === 'Customer';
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
  const title = rooms ? 'Job rooms' : myApplications ? 'My applications' : customer ? 'My jobs' : worker ? 'Find local shifts' : 'Staffing desk';

  return <Shell account={account} current={rooms ? 'rooms' : myApplications ? 'applications' : 'jobs'}>
    {customer && param('saved') === '1' && <p className="notice" role="status">Job saved. Follow its status in My jobs.</p>}
    {myApplications && param('withdrawn') === '1' && <p className="notice" role="status">Assignment withdrawn. The operator can arrange a replacement.</p>}
    {error && <p role="alert" className="alert">{error}</p>}
    {detail && <Link href="/pilot">Back to Pilot desk</Link>}
    {!detail && !rooms && !myApplications && <section className="hero">
      <div className="hero-content"><p className="hero-kicker"><span /> JAMSHEDPUR WORKSPACE</p>
        <h1>{customer ? 'Your staffing dashboard' : worker ? 'Find your next shift' : 'Manage job staffing'}</h1>
        <p>{customer ? 'Post jobs and track your crew from interest to confirmation.' : worker ? 'Browse local jobs, express interest and respond to offers.' : 'Review applicants, offer slots and get crews ready for their shifts.'}</p>
        {customer && <Link href="/post" className="button hero-button"><Plus size={19} />Post a job</Link>}
      </div>
      <div className="hero-art" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" /><div className="art-icon"><UsersRound size={51} strokeWidth={1.5}/></div><span className="art-spark">✦</span><span className="art-dot" /></div>
    </section>}
    {customer && !rooms && <div className="metrics">
      <div><span className="metric-icon violet"><BriefcaseBusiness size={21}/></span><div><span>Total jobs</span><strong>{jobs.length}</strong></div></div>
      <div><span className="metric-icon amber"><UsersRound size={21}/></span><div><span>Staffing open</span><strong>{jobs.filter(staffingOpen).length}</strong></div></div>
      <div><span className="metric-icon green"><CheckCheck size={21}/></span><div><span>Crews ready</span><strong>{jobs.filter(crewReady).length}</strong></div></div>
    </div>}
    {!rooms && !myApplications && <>
      {account.role === 'Operator' && jobs.some(job => job.reviewStatus === 'pending') &&
        <Link className="button primary" href="/pilot#review">Review {jobs.filter(job => job.reviewStatus === 'pending').length} pending jobs</Link>}
      {feed && !profile && <Link className="button secondary" href="/profile">Complete your profile to apply</Link>}
      {feed && pendingOffers.length > 0 &&
        <Link className="button primary" href="/?view=applications">Respond to {pendingOffers.length} {pendingOffers.length === 1 ? 'offer' : 'offers'}</Link>}
    </>}
    {myApplications && pendingOffers.length > 0 && <section className="room-panel offer-summary">
      <h2>Offers to respond to</h2>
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
          <p>{rooms ? 'Reporting details and rosters for your confirmed crews.' : myApplications ? 'Track interest, offers and confirmations.' : customer ? 'Track staffing progress and open ready job rooms.' : worker ? 'Available shifts across Jamshedpur.' : 'Review applicants and manage offers for each job.'}</p></div>
        {!worker && !rooms && !detail && <nav className="filters" aria-label="Filter jobs">
          {[['/', 'All jobs', ''], ['/?filter=staffing', 'Staffing', 'staffing'], ['/?filter=ready', 'Crew ready', 'ready']].map(([href, label, value]) =>
            <Link key={href} href={href!} aria-current={filter === value ? 'page' : undefined}>{label}</Link>)}
        </nav>}
      </div>
      {feed && <FeedFilters areas={areas} area={area} category={category} date={date} />}
      {visible.length === 0 && <div className="empty">{rooms ? <LockKeyhole /> : <ClipboardList />}<p>{rooms ? 'Your job rooms appear when the full crew confirms.' : myApplications ? 'Your applications appear here after you express interest.' : worker ? area || category || date ? 'No shifts match these filters.' : 'No shifts are available right now.' : jobs.length ? 'No jobs match this filter.' : customer ? 'You haven’t posted any jobs yet.' : 'No staffing requests yet. New jobs will appear here.'}</p>{myApplications && <Link className="button primary" href="/">Browse jobs</Link>}</div>}
      <div className="job-grid">
        {visible.map(job => <JobCard key={job.id} job={job}>
          {myApplications && job.room && myRooms.has(job.id) && <RoomLink job={job} />}
          {operator && !rooms && !detail && <Link href={'/?job=' + job.id}>View booking details</Link>}
          {detail && <nav className="responses" aria-label="Job management">
            {job.reviewStatus === 'pending' ? <Link href={'/pilot#review-' + job.id}>Review submission</Link> : <span>Review decision recorded</span>}
            {job.reviewStatus === 'approved' && <Link href={'/attendance/' + job.id}>Attendance and closeout</Link>}
            {jobCompleted(job) && <Link href={'/settlements/' + job.id}>Settlement</Link>}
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
              {shift.cancelledAt && <span className="badge open">Shift cancelled</span>}
              {shift.cancelledAt && customer && <p>{shift.cancellationReason}</p>}
              {shift.closedAt && <span className="badge ready">Shift closed</span>}
              {roles.map(role => {
                const application = ownApplications.get(role.id);
                const available = slotsAvailable(role);
                const availability = available > 0 ? available + (available === 1 ? ' slot available' : ' slots available')
                  : role.confirmed === role.needed ? 'Role filled' : 'Slots currently held';
                return <div className="role-group" id={myApplications ? 'assignment-' + role.id : operator ? 'role-' + role.id : undefined} key={role.id}>
                  <h5>{role.name}</h5>
                  {upcoming && roleNeedsReplacement(role) && <span className="badge open">Replacement needed</span>}
                  <RoleFacts role={role} />
                  <p className="availability">{worker && upcoming ? availability : `${role.confirmed} of ${role.needed} confirmed`}</p>
                  {customer && !shift.cancelledAt && !shiftIsUpcoming(shift) && <AttendanceTotals role={role} />}
                  {operator && job.reviewStatus === 'approved' && <OperatorRole job={job} role={role} upcoming={upcoming}
                    applications={applicants.filter(application => application.requirement === role.id)} />}
                  {application && <strong className="application-status">{states[application.status]}</strong>}
                  {feed && !application && (available === 0
                    ? <button className="button secondary" disabled>I’m interested</button>
                    : profile ? <Action name="apply" job={job.id} requirement={role.id}>I’m interested</Action>
                      : <Link className="button secondary" href="/profile">Complete profile to apply</Link>)}
                  {myApplications && application?.status === 'confirmed' && !upcoming && <AttendanceRecord record={application.attendance} />}
                  {myApplications && application?.status === 'confirmed' && (upcoming
                    ? <details className="withdrawal">
                      <summary>Withdraw from assignment</summary>
                      <p><strong>{job.title}</strong> · {role.name} · {shift.name}</p>
                      <ShiftTime shift={shift} />
                      <p>This releases your slot for this assignment.</p>
                      <Action name="withdraw" job={job.id} requirement={role.id} variant="secondary">Confirm withdrawal</Action>
                    </details>
                    : <p className="availability">This shift has started. Contact the operator for help.</p>)}
                  {feed && application?.status === 'offered' && <Link className="button primary" href={'/?view=applications#assignment-' + role.id}>Respond to offer</Link>}
                  {myApplications && upcoming && application?.status === 'offered' && <div className="responses">
                    <Action name="confirm" job={job.id} requirement={role.id}>Accept offer</Action>
                    <Action name="decline" job={job.id} requirement={role.id} variant="secondary">Decline</Action>
                  </div>}
                </div>;
              })}
            </section>;
          })}
          {!rooms && customer && <>
            {job.reviewStatus === 'approved' && <p className="availability">{jobCompleted(job)
              ? 'Shifts are closed. Open your bill for the settlement status.'
              : job.room ? 'Open the job room for reporting details and the current roster.'
              : staffingOpen(job) ? 'The operator will offer slots and track confirmations. The room opens when the crew is ready.'
              : 'The operator will record attendance and close the shifts.'}</p>}
            {job.reviewReason && <p>{job.reviewReason}</p>}
            {job.reviewStatus === 'pending' && <p>The operator will review your job before workers can see it.</p>}
            {job.reviewStatus === 'changes' && <Link className="button secondary" href={'/post?edit=' + job.id}>Revise and resubmit</Link>}
            {cancellationJobs.has(job.id) ? <p>Cancellation requested. The operator will review the affected shifts.</p> :
              job.reviewStatus !== 'declined' && job.shifts.some(shiftIsUpcoming) && <details className="withdrawal">
                <summary>Request cancellation</summary>
                <form className="job-form" action="/api/pilot" method="post">
                  <input type="hidden" name="action" value="request-cancellation" /><input type="hidden" name="job" value={job.id} />
                  <label>Reason (optional)<textarea name="reason" maxLength={500} rows={2} /></label>
                  <button className="button secondary">Send cancellation request</button>
                </form>
              </details>}
            {responses.has(job.id) && <p>Cancellation request reviewed · {responses.get(job.id)}</p>}
            <Link href={'/issues?job=' + job.id}>Report a job issue</Link>
          </>}
          {!rooms && myApplications && applications.some(item => item.job === job.id && ['confirmed','withdrawn','cancelled'].includes(item.status)) &&
            <Link href={'/issues?job=' + job.id}>Report a job issue</Link>}
          {!rooms && ((jobCompleted(job) && (customer || account.role === 'Operator')) || payouts.has(job.id)) &&
            <Link className="button secondary" href={'/settlements/' + job.id}>
              {customer ? 'View bill' : worker ? 'View my payouts' : 'Review settlement'}
            </Link>}
          {job.room && (rooms || customer || (!myApplications && myRooms.has(job.id))) && <RoomLink job={job} />}
          {!rooms && account.role === 'Operator' && job.reviewStatus === 'approved' && <OperatorReporting job={job} instructions={instructions?.get(job.id) ?? ''} />}
        </JobCard>)}
      </div>
    </section>
  </Shell>;
}
