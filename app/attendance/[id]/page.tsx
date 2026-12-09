import { getLanguage, getTranslator } from '../../../lib/language-server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { attendanceLabels, formatAttendanceTime, istInputValue, shiftInstant } from '../../../lib/attendance';
import type { Attendance, AttendanceEvent } from '../../../lib/attendance';
import { jobCompleted, operatorAttendance, shiftIsUpcoming, type Applicant, type Shift } from '../../../lib/db';
import { activeAccount } from '../../../lib/session';
import { AttendanceRecord, AttendanceTotals } from '../../attendance-ui';
import { Shell, ShiftTime } from '../../ui';

async function AssignmentAttendance({ job, shift, applicant, events }: {
  job: number; shift: Shift; applicant: Applicant; events: AttendanceEvent[];
}) {
  const t = await getTranslator();
  const language = await getLanguage();
  const record = applicant.attendance;
  const fields = <>
    <input type="hidden" name="job" value={job} />
    <input type="hidden" name="shift" value={shift.id} />
    <input type="hidden" name="requirement" value={applicant.requirement} />
    <input type="hidden" name="worker" value={applicant.worker} />
    <input type="hidden" name="version" value={events[0]?.id ?? 0} />
  </>;
  return <div className="attendance-assignment">
    <strong>{applicant.profile.displayName}</strong>
    {applicant.status === 'withdrawn' ? <span className="availability">{t("Withdrawn")}</span> : <>
      <AttendanceRecord record={record} />
      {!shiftIsUpcoming(shift) && <>
        {!shift.closedAt && (record.status === 'pending' || record.status === 'checked_in') && <form className="responses" method="post" action="/api/action">
          {fields}
          {record.status === 'pending' ? <>
            <button className="button primary" name="action" value="check-in">{t("Check in")}</button>
            <button className="button secondary" name="action" value="no-show">{t("Mark no-show")}</button>
          </> : <button className="button primary" name="action" value="check-out">{t("Check out")}</button>}
        </form>}
        <details className="withdrawal">
          <summary>{t("Correct attendance")}</summary>
          <form className="job-form" method="post" action="/api/action">
            {fields}
            <input type="hidden" name="action" value="correct" />
            <label>{t("Corrected status")}<select name="status" defaultValue={record.status}>
              {Object.entries(attendanceLabels).filter(([status]) => !shift.closedAt || status === 'checked_out' || status === 'no_show')
                .map(([status, label]) => <option value={status} key={status}>{t(label)}</option>)}
            </select></label>
            <p>{t("Enter the actual IST times for the corrected status.")}</p>
            <label>{t("Check-in (IST)")}<input type="datetime-local" name="checkedIn" step=".001" defaultValue={istInputValue(record.checkedIn)} /></label>
            <label>{t("Checkout (IST)")}<input type="datetime-local" name="checkedOut" step=".001" defaultValue={istInputValue(record.checkedOut)} /></label>
            <label>{t("No-show recorded (IST)")}<input type="datetime-local" name="noShowAt" step=".001" defaultValue={istInputValue(record.noShowAt)} /></label>
            <label>{t("Reason")}<textarea name="reason" rows={2} maxLength={500} required /></label>
            <button className="button secondary">{t("Save correction")}</button>
          </form>
        </details>
      </>}
      {events.length > 0 && <details className="withdrawal">
        <summary>{t("Attendance history")}</summary>
        <ul className="attendance-history">{events.map(event => <li key={event.id}>
          <p><strong>{event.operator}</strong> · {formatAttendanceTime(event.recordedAt, language)}</p>
          {event.reason && <>
            <p>{t("Reason")} {event.reason}</p>
            <p>{t("Previous value")}</p><AttendanceRecord record={JSON.parse(event.previous) as Attendance} />
            <p>{t("New value")}</p>
          </>}
          <AttendanceRecord record={event} />
        </li>)}</ul>
      </details>}
    </>}
  </div>;
}

export default async function AttendancePage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const t = await getTranslator();
  const language = await getLanguage();
  const account = await activeAccount();
  const id = Number((await params).id);
  const data = account && Number.isSafeInteger(id) && operatorAttendance(account, id);
  if (!account || !data) notFound();
  const { job, applicants, events } = data;
  const { error } = await searchParams;
  return <Shell account={account} current="jobs">
    <div className="form-heading">
      <Link href="/" className="back-link">{t("Staffing desk")}</Link>
      <h1>{t('Attendance')}</h1><p>{job.title}</p>
      {jobCompleted(job) && <span className="badge ready completion-badge">{t("Completed")}</span>}
    </div>
    {error && <p role="alert" className="alert">{t(error)}</p>}
    {job.shifts.map(shift => {
      if (shift.cancelledAt) return <section className="room-panel" key={shift.id}>
        <h2>{shift.name}</h2><ShiftTime shift={shift} /><p>{t("Cancelled ·")} {shift.cancellationReason}</p>
      </section>;
      const ended = Date.now() >= shiftInstant(shift.ends);
      const resolved = shift.roles.every(role => role.confirmed === role.resolved);
      return <section className="room-panel" key={shift.id}>
        <h2>{shift.name}</h2><ShiftTime shift={shift} />
        {shiftIsUpcoming(shift) && <p>{t("Attendance opens at the scheduled shift start.")}</p>}
        {shift.roles.map(role => <section className="shift-group" key={role.id}>
          <h3>{role.name}</h3><AttendanceTotals role={role} />
          {role.confirmed === 0 && <span className="availability">{t("No confirmed workers")}</span>}
          {applicants.filter(applicant => applicant.requirement === role.id && (applicant.status === 'confirmed' || applicant.status === 'withdrawn'))
            .map(applicant => <AssignmentAttendance key={applicant.worker} job={job.id} shift={shift} applicant={applicant}
              events={events.filter(event => event.requirement === role.id && event.worker === applicant.worker)} />)}
        </section>)}
        {shift.closedAt ? <p>{t("Closed")} {formatAttendanceTime(shift.closedAt, language)}</p> : ended && (resolved
          ? <form className="shift-close" method="post" action="/api/action">
            <input type="hidden" name="job" value={job.id} /><input type="hidden" name="shift" value={shift.id} />
            <button className="button primary" name="action" value="close-shift">{t("Close shift")}</button>
          </form>
          : <p>{t("Check out or mark a no-show for each confirmed worker to close this shift.")}</p>)}
      </section>;
    })}
  </Shell>;
}
