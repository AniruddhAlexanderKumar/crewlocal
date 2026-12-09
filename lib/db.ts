import { pilotMode } from './pilot-config';
import { configuredFee, attendanceSettlementChange } from './settlements';
import { createSettlements } from './settlement-schema.mjs';
import { estimatePaise } from './money';
import { canAccessRoom, notify, notifyRoomReady } from './coordination';
import { transaction } from './transaction';
import { isAttendanceAction, parseIstAttendance, pendingAttendance, shiftInstant, type Attendance, type AttendanceEvent, type AttendanceStatus } from './attendance';
import { parseStaffing } from './staffing';
import { db } from './database.mjs';
import { isJobCategory, type JobCategory } from './jobs';

export type Account = { id: string; name: string; role: 'Customer' | 'Worker' | 'Operator' };
export type StaffingCounts = { needed: number; confirmed: number; offered: number };
export type Requirement = StaffingCounts & { id: number; name: string; pay: number; skills: string; withdrawn: number; attended: number; noShows: number; resolved: number };
export type Shift = { id: number; name: string; starts: string; ends: string; closedAt: string | null; cancelledAt: string | null; cancellationReason: string | null; roles: Requirement[] };
export type ReviewStatus = 'pending' | 'approved' | 'changes' | 'declined';
export type Job = StaffingCounts & {
  id: number; owner: string; title: string; description: string; area: string;
  category: JobCategory; reviewStatus: ReviewStatus; reviewReason: string | null; reviewVersion: number; room: number | null; shifts: Shift[];
};
type Status = 'interested' | 'offered' | 'confirmed' | 'declined' | 'withdrawn' | 'expired' | 'cancelled';
export type Application = { job: number; requirement: number; worker: string; status: Status; attendance: Attendance };
export type WorkerProfile = {
  displayName: string; workArea: string; categories: JobCategory[]; skills: string; experience: string;
};
type ProfileRow = Omit<WorkerProfile, 'categories'> & { categories: string };
export type Applicant = Application & { profile: WorkerProfile };

export function slotsAvailable(job: StaffingCounts) {
  return job.needed - job.offered - job.confirmed;
}

export function roleNeedsReplacement(role: Requirement) {
  return role.withdrawn > 0 && role.confirmed < role.needed;
}

export function jobNeedsReplacement(job: Job) {
  return job.shifts.some(shift => shiftIsUpcoming(shift) && shift.roles.some(roleNeedsReplacement));
}

export function staffingOpen(job: Job) {
  return job.reviewStatus === 'approved' && job.shifts.some(shift => shiftIsUpcoming(shift) && shift.roles.some(role => role.confirmed < role.needed));
}

export function crewReady(job: Job) {
  return job.room !== null && job.shifts.some(shift => !shift.cancelledAt) &&
    job.shifts.every(shift => shift.cancelledAt || shift.roles.every(role => role.confirmed >= role.needed));
}

export function shiftIsUpcoming(shift: Shift) {
  return !shift.cancelledAt && shiftInstant(shift.starts) > Date.now();
}

export function jobCompleted(job: Job) {
  return job.shifts.some(shift => !!shift.closedAt) && jobInactive(job);
}

export function jobInactive(job: Job) {
  return job.shifts.every(shift => !!(shift.closedAt || shift.cancelledAt));
}

function readProfile(row: ProfileRow): WorkerProfile {
  return { ...row, categories: JSON.parse(row.categories) };
}

const profileFields = `
  COALESCE(worker_profiles.display_name, worker.name) AS displayName,
  COALESCE(worker_profiles.work_area, '') AS workArea,
  COALESCE(worker_profiles.categories, '[]') AS categories,
  COALESCE(worker_profiles.skills, '') AS skills,
  COALESCE(worker_profiles.experience, '') AS experience
`;

export function getWorkerProfile(account: Account) {
  if (account.role !== 'Worker') return;
  const row = db().prepare(`SELECT ${profileFields} FROM user AS worker JOIN worker_profiles
    ON worker_profiles.worker = worker.id WHERE worker.id = ?`).get(account.id) as ProfileRow | undefined;
  return row && readProfile(row);
}

class ActionError extends Error {}

const visibleJobs = `
  FROM jobs JOIN user AS customer ON customer.id = jobs.owner AND customer.role = 'Customer'
`;
const applicationJoins = `
  JOIN requirements ON requirements.id = applications.requirement
  JOIN shifts ON shifts.id = requirements.shift
  JOIN jobs ON jobs.id = shifts.job JOIN user AS customer ON customer.id = jobs.owner AND customer.role = 'Customer'
`;

// Shift timestamps are stored in IST. A hold stops counting at its scheduled start.
const shiftUpcomingSql = "unixepoch(shifts.starts || ':00+05:30') > unixepoch()";
const shiftNotCancelled = 'NOT EXISTS (SELECT 1 FROM shift_cancellations WHERE shift = shifts.id)';
const effectiveStatus = `CASE WHEN NOT (${shiftNotCancelled}) AND applications.status IN ('interested','offered','confirmed')
  THEN 'cancelled' WHEN applications.status = 'offered' AND NOT (${shiftUpcomingSql})
  THEN 'expired' ELSE applications.status END`;
const attendanceJoin = 'LEFT JOIN latest_attendance AS attendance ON attendance.requirement = applications.requirement AND attendance.worker = applications.worker';

function selectJobs(where = '', ...parameters: (number | string)[]): Job[] {
  const rows = db().prepare(`SELECT jobs.id AS job, jobs.owner, jobs.title, jobs.description, jobs.area,
    jobs.category, jobs.review_status AS reviewStatus, jobs.review_reason AS reviewReason, jobs.review_version AS reviewVersion,
    shift_cancellations.cancelledAt, shift_cancellations.reason AS cancellationReason, rooms.job AS room, shifts.id AS shift, shifts.name AS shiftName, shifts.starts, shifts.ends, shift_closures.closedAt,
    requirements.id, requirements.name, requirements.needed, requirements.pay, requirements.skills,
    COALESCE(SUM(applications.status = 'confirmed' AND shift_cancellations.shift IS NULL), 0) AS confirmed,
    COALESCE(SUM(applications.status = 'offered' AND shift_cancellations.shift IS NULL AND ${shiftUpcomingSql}), 0) AS offered,
    COALESCE(SUM(applications.status = 'withdrawn'), 0) AS withdrawn,
    COUNT(CASE WHEN applications.status = 'confirmed' AND attendance.status IN ('checked_in','checked_out') THEN 1 END) AS attended,
    COUNT(CASE WHEN applications.status = 'confirmed' AND attendance.status = 'no_show' THEN 1 END) AS noShows,
    COUNT(CASE WHEN applications.status = 'confirmed' AND attendance.status IN ('checked_out','no_show') THEN 1 END) AS resolved
    ${visibleJobs} JOIN shifts ON shifts.job = jobs.id JOIN requirements ON requirements.shift = shifts.id
    LEFT JOIN shift_cancellations ON shift_cancellations.shift = shifts.id
    LEFT JOIN rooms ON rooms.job = jobs.id LEFT JOIN shift_closures ON shift_closures.shift = shifts.id
    LEFT JOIN applications ON applications.requirement = requirements.id ${attendanceJoin}
    ${where} GROUP BY requirements.id ORDER BY jobs.id DESC, shifts.starts, shifts.id, requirements.id`).all(...parameters) as
    (Requirement & Pick<Job, 'owner' | 'title' | 'description' | 'area' | 'category' | 'room' | 'reviewStatus' | 'reviewReason' | 'reviewVersion'> &
      { job: number; shift: number; shiftName: string; starts: string; ends: string; closedAt: string | null; cancelledAt: string | null; cancellationReason: string | null })[];
  const byJob = new Map<number, Job>();
  const byShift = new Map<number, Shift>();
  for (const { job: id, owner, title, description, area, category, reviewStatus, reviewReason, reviewVersion, room, shift: key, shiftName, starts, ends, closedAt, cancelledAt, cancellationReason, ...role } of rows) {
    let job = byJob.get(id);
    if (!job) {
      job = { id, owner, title, description, area, category, reviewStatus, reviewReason, reviewVersion, room, shifts: [], needed: 0, confirmed: 0, offered: 0 };
      byJob.set(id, job);
    }
    let shift = byShift.get(key);
    if (!shift) {
      shift = { id: key, name: shiftName, starts, ends, closedAt, cancelledAt, cancellationReason, roles: [] };
      job.shifts.push(shift);
      byShift.set(key, shift);
    }
    shift.roles.push(role);
    if (!cancelledAt) job.needed += role.needed;
    job.confirmed += role.confirmed;
    job.offered += role.offered;
  }
  return [...byJob.values()];
}

export function listJobs(account: Account): Job[] {
  if (account.role === 'Customer') return selectJobs('WHERE jobs.owner = ?', account.id);
  return account.role === 'Worker' ? selectJobs("WHERE jobs.review_status = 'approved'") : selectJobs();
}

export function jobForRevision(account: Account, id: number) {
  if (account.role !== 'Customer') return;
  const [job] = selectJobs("WHERE jobs.id = ? AND jobs.owner = ? AND jobs.review_status = 'changes'", id, account.id);
  if (!job) return;
  const details = db().prepare('SELECT address FROM jobs WHERE id = ?').get(id);
  return { ...job, address: String(details?.address ?? '') };
}

type ApplicationRow = Omit<Application, 'attendance'> & Omit<Attendance, 'status'> & { attendanceStatus: AttendanceStatus };

const applicationFields = `jobs.id AS job, applications.requirement, applications.worker, ${effectiveStatus} AS status,
  COALESCE(attendance.status, 'pending') AS attendanceStatus, attendance.checkedIn, attendance.checkedOut, attendance.noShowAt`;

function applicationFromRow({ job, requirement, worker, status, attendanceStatus, checkedIn, checkedOut, noShowAt }: ApplicationRow): Application {
  return { job, requirement, worker, status, attendance: { status: attendanceStatus, checkedIn, checkedOut, noShowAt } };
}

export function listApplications(account: Account): Application[] {
  if (account.role !== 'Worker') return [];
  const rows = db().prepare(`SELECT ${applicationFields}
    FROM applications ${applicationJoins} ${attendanceJoin} WHERE applications.worker = ?`).all(account.id) as ApplicationRow[];
  return rows.map(applicationFromRow);
}

export function listApplicants(account: Account, job?: number): Applicant[] {
  if (account.role !== 'Operator') return [];
  const statement = db().prepare(`SELECT ${applicationFields}, ${profileFields}
    FROM applications JOIN user AS worker ON worker.id = applications.worker AND worker.role = 'Worker'
    LEFT JOIN worker_profiles ON worker_profiles.worker = worker.id
    ${applicationJoins} ${attendanceJoin} ${job === undefined ? '' : 'WHERE jobs.id = ?'} ORDER BY displayName, worker.id`);
  const rows = (job === undefined ? statement.all() : statement.all(job)) as (ApplicationRow & ProfileRow)[];
  return rows.map(row => ({ ...applicationFromRow(row), profile: readProfile({
    displayName: row.displayName, workArea: row.workArea, categories: row.categories, skills: row.skills, experience: row.experience,
  }) }));
}

export function operatorAttendance(account: Account, id: number) {
  if (account.role !== 'Operator') return;
  const [job] = selectJobs('WHERE jobs.id = ?', id);
  if (!job || job.reviewStatus !== 'approved') return;
  const events = db().prepare(`SELECT event.id, event.requirement, event.worker, event.status, event.checkedIn,
    event.checkedOut, event.noShowAt, event.previous, event.reason, event.recordedAt, user.name AS operator
    FROM attendance_events AS event JOIN user ON user.id = event.recordedBy
    JOIN requirements ON requirements.id = event.requirement JOIN shifts ON shifts.id = requirements.shift
    WHERE shifts.job = ? ORDER BY event.id DESC`).all(id) as AttendanceEvent[];
  return { job, applicants: listApplicants(account, id), events };
}

export function getRoom(account: Account, id: number) {
  return transaction(() => {
    if (!canAccessRoom(account, id)) return;
    const [job] = selectJobs('WHERE jobs.id = ?', id);
    if (!job) return;
    const crew = db().prepare(`SELECT worker.id, applications.requirement, COALESCE(worker_profiles.display_name, worker.name) AS name
      FROM applications JOIN user AS worker ON worker.id = applications.worker AND worker.role = 'Worker'
      LEFT JOIN worker_profiles ON worker_profiles.worker = worker.id
      ${applicationJoins} WHERE jobs.id = ? AND status = 'confirmed' AND ${shiftNotCancelled} ORDER BY name, worker.id`).all(id) as
      (Pick<Account, 'name' | 'id'> & { requirement: number })[];
    const reporting = db().prepare('SELECT jobs.address, jobs.instructions, user.name AS requester FROM jobs JOIN user ON user.id = jobs.owner WHERE jobs.id = ?').get(id) as { address: string; instructions: string; requester: string };
    return { job, crew, ...reporting };
  }, 'read');
}

function hasScheduleConflict(worker: string, requirement: number, shift: Shift) {
  return db().prepare(`SELECT 1 FROM applications JOIN requirements ON requirements.id = applications.requirement
    JOIN shifts ON shifts.id = requirements.shift
    WHERE applications.worker = ? AND applications.requirement <> ? AND ${shiftNotCancelled}
      AND (applications.status = 'confirmed' OR (applications.status = 'offered' AND ${shiftUpcomingSql})) AND shifts.starts < ? AND shifts.ends > ?
    LIMIT 1`).get(worker, requirement, shift.ends, shift.starts);
}

export function operatorInstructions(account: Account) {
  if (account.role !== 'Operator') return new Map<number, string>();
  const rows = db().prepare(`SELECT jobs.id, jobs.instructions FROM jobs JOIN user
    ON user.id = jobs.owner AND user.role = 'Customer'`).all() as { id: number; instructions: string }[];
  return new Map(rows.map(row => [row.id, row.instructions]));
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ActionError(message);
}
function recordAttendance(account: Account, job: Job, action: string, field: (key: string) => string) {
  check(account.role === 'Operator', 'Only the operator can record attendance.');
  const shift = job.shifts.find(item => item.id === Number(field('shift')));
  check(shift, 'Choose a shift for this job.');
  check(!shift.cancelledAt, 'This shift was cancelled.');
  const now = Date.now();
  const recordedAt = new Date(now).toISOString();
  if (action === 'close-shift') {
    if (shift.closedAt) return;
    check(now >= shiftInstant(shift.ends), 'The shift has not ended.');
    check(shift.roles.every(role => role.confirmed === role.resolved), 'Check out or mark a no-show for every confirmed assignment first.');
    db().prepare('INSERT INTO shift_closures (shift, closedBy, closedAt) VALUES (?, ?, ?)').run(shift.id, account.id, recordedAt);
    if (job.shifts.every(item => item.id === shift.id || item.closedAt || item.cancelledAt)) createSettlements(db(), job.id);
    return;
  }
  check(now >= shiftInstant(shift.starts), 'Attendance opens at the scheduled shift start.');
  const role = shift.roles.find(item => item.id === Number(field('requirement')));
  check(role, 'Choose a role for this shift.');
  const worker = field('worker');
  const assignment = db().prepare('SELECT status FROM applications WHERE requirement = ? AND worker = ?').get(role.id, worker);
  check(assignment?.status === 'confirmed', 'Attendance is only available for confirmed assignments.');
  const current = db().prepare('SELECT id, status, checkedIn, checkedOut, noShowAt FROM latest_attendance WHERE requirement = ? AND worker = ?')
    .get(role.id, worker) as (Attendance & { id: number }) | undefined;
  const { status, checkedIn, checkedOut, noShowAt } = current ?? pendingAttendance;
  const previous: Attendance = { status, checkedIn, checkedOut, noShowAt };
  let next: Attendance;
  let reason: string | null = null;
  if (action === 'correct') {
    reason = field('reason');
    check(reason.length > 0 && reason.length <= 500, 'Enter a correction reason of up to 500 characters.');
    const correctedStatus = field('status');
    check(correctedStatus === 'pending' || correctedStatus === 'checked_in' || correctedStatus === 'checked_out' || correctedStatus === 'no_show', 'Choose a valid attendance status.');
    check(!shift.closedAt || correctedStatus === 'checked_out' || correctedStatus === 'no_show', 'A closed shift requires a checkout or no-show.');
    const time = (key: string) => {
      const value = parseIstAttendance(field(key));
      check(value && Date.parse(value) >= shiftInstant(shift.starts) && Date.parse(value) <= now,
        'Enter actual IST times between the scheduled start and now.');
      return value;
    };
    next = {
      status: correctedStatus,
      checkedIn: correctedStatus === 'checked_in' || correctedStatus === 'checked_out' ? time('checkedIn') : null,
      checkedOut: correctedStatus === 'checked_out' ? time('checkedOut') : null,
      noShowAt: correctedStatus === 'no_show' ? time('noShowAt') : null,
    };
    check(!next.checkedOut || !next.checkedIn || next.checkedOut >= next.checkedIn, 'Checkout cannot precede check-in.');
    if (JSON.stringify(next) === JSON.stringify(previous)) return;
    check(field('version') === String(current?.id ?? 0), 'Attendance changed. Review the current record before correcting it.');
  } else {
    if ((action === 'check-in' && checkedIn) || (action === 'check-out' && status === 'checked_out') ||
        (action === 'no-show' && status === 'no_show')) return;
    check(!shift.closedAt, 'This shift is closed. Use a correction to update attendance.');
    check(field('version') === String(current?.id ?? 0), 'Attendance changed. Review the current record before updating it.');
    if (action === 'check-out') {
      check(status === 'checked_in' && checkedIn, 'Check in before checking out.');
      check(recordedAt >= checkedIn, 'Checkout cannot precede check-in.');
      next = { ...previous, status: 'checked_out', checkedOut: recordedAt };
    } else {
      check(status === 'pending', 'Use a correction to change recorded attendance.');
      next = action === 'check-in' ? { ...previous, status: 'checked_in', checkedIn: recordedAt }
        : { ...previous, status: 'no_show', noShowAt: recordedAt };
    }
  }
  const event = db().prepare(`INSERT INTO attendance_events (requirement,worker,action,status,checkedIn,checkedOut,noShowAt,previous,reason,recordedBy,recordedAt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(role.id, worker, action, next.status, next.checkedIn, next.checkedOut, next.noShowAt,
      JSON.stringify(previous), reason, account.id, recordedAt);
  if (action === 'correct') attendanceSettlementChange(job.id, role.id, worker, event.lastInsertRowid,
    role.pay * (Number(next.status === 'checked_out') - Number(previous.status === 'checked_out')));
}

export function perform(account: Account, form: FormData) {
  const field = (key: string) => String(form.get(key) ?? '').trim();
  const action = field('action');
  if (action === 'profile') {
    check(account.role === 'Worker', 'Only workers can edit a worker profile.');
    const displayName = field('displayName');
    const workArea = field('workArea');
    const skills = field('skills');
    const experience = field('experience');
    const categories = [...new Set(form.getAll('categories').map(String))];
    check(displayName.length > 0 && displayName.length <= 100 && workArea.length > 0 && workArea.length <= 80,
      'Enter a display name and primary work area.');
    check(categories.every(isJobCategory), 'Choose preferred categories from the list.');
    check(skills.length <= 300 && experience.length <= 600, 'Keep skills within 300 characters and experience within 600.');
    db().prepare(`INSERT INTO worker_profiles (worker, display_name, work_area, categories, skills, experience)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(worker) DO UPDATE SET
      display_name = excluded.display_name, work_area = excluded.work_area, categories = excluded.categories,
      skills = excluded.skills, experience = excluded.experience`)
      .run(account.id, displayName, workArea, JSON.stringify(categories), skills, experience);
    return;
  }
  if (action === 'post' || action === 'revise-job') {
    check(account.role === 'Customer', 'Only customers can post jobs.');
    const submissionId = field('submissionId');
    check(!submissionId || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submissionId), 'Reload the form before posting.');
    const [title, description, area] = ['title', 'description', 'area'].map(field);
    const category = field('category') || 'Other';
    const address = field('address');
    check(isJobCategory(category), 'Choose a job category.');
    check(address.length <= 300, 'Keep the address within 300 characters.');
    check(title.length > 0 && title.length <= 100 && description.length > 0 && description.length <= 2000 && area.length > 0 && area.length <= 80,
      'Enter a title, description and area.');
    const staffing = parseStaffing(form);
    check(typeof staffing !== 'string', typeof staffing === 'string' ? staffing : '');
    const fee = configuredFee();
    check(!form.has('quotedFee') || field('quotedFee') === String(fee), 'The operator fee changed. Review the new estimate before posting.');
    check(estimatePaise(staffing.flatMap(shift => shift.roles), fee), 'The estimated total is too large.');
    return transaction(() => {
      if (submissionId) {
        const previous = db().prepare('SELECT job FROM job_submissions WHERE owner = ? AND token = ?').get(account.id, submissionId);
        if (previous) return Number(previous.job);
      }
      const first = staffing[0];
      const primary = first.roles[0];
      // Keep the old columns for compatibility with legacy database maintenance.
      let job: number | bigint;
      if (action === 'revise-job') {
        job = Number(field('job'));
        const editable = db().prepare("SELECT 1 FROM jobs WHERE id = ? AND owner = ? AND review_status = 'changes' AND review_version = ?")
          .get(job, account.id, Number(field('reviewVersion')));
        check(editable, 'This job is no longer awaiting your revision.');
        db().prepare('DELETE FROM requirements WHERE shift IN (SELECT id FROM shifts WHERE job = ?)').run(job);
        db().prepare('DELETE FROM shifts WHERE job = ?').run(job);
        db().prepare(`UPDATE jobs SET title=?, description=?, area=?, starts=?, ends=?, needed=?, pay=?, category=?, skill_requirements=?, address=?, operator_fee=?,
          review_status='pending', review_reason=NULL, review_version=review_version+1 WHERE id=?`)
          .run(title, description, area, first.starts, first.ends, primary.needed, primary.pay, category, primary.skills, address, fee, job);
      } else {
        job = db().prepare(`INSERT INTO jobs (owner,title,description,area,starts,ends,needed,pay,category,skill_requirements,address,operator_fee,review_status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(account.id, title, description, area, first.starts, first.ends,
          primary.needed, primary.pay, category, primary.skills, address, fee, pilotMode() ? 'pending' : 'approved').lastInsertRowid;
      }
      const insertShift = db().prepare('INSERT INTO shifts (job, name, starts, ends) VALUES (?, ?, ?, ?)');
      const insertRole = db().prepare('INSERT INTO requirements (shift, name, needed, pay, skills) VALUES (?, ?, ?, ?, ?)');
      for (const shift of staffing) {
        const id = insertShift.run(job, shift.name, shift.starts, shift.ends).lastInsertRowid;
        for (const role of shift.roles) insertRole.run(id, role.name, role.needed, role.pay, role.skills);
      }
      if (submissionId) db().prepare('INSERT INTO job_submissions VALUES (?, ?, ?)').run(account.id, submissionId, job);
      return Number(job);
    });
  }
  const id = Number(field('job'));
  check(Number.isSafeInteger(id) && id > 0, 'Choose a job.');
  transaction(() => {
    const [job] = selectJobs('WHERE jobs.id = ?', id);
    check(job, 'This job could not be found.');
    if (isAttendanceAction(action)) {
      check(job.reviewStatus === 'approved', 'This job is awaiting publication.');
      recordAttendance(account, job, action, field);
      return;
    }
    if (action === 'instructions') {
      check(account.role === 'Operator', 'Only the operator can edit reporting instructions.');
      check(field('instructions').length <= 2000, 'Keep instructions within 2,000 characters.');
      db().prepare('UPDATE jobs SET instructions = ? WHERE id = ?').run(field('instructions'), id);
      return;
    }
    const target = Number(field('requirement'));
    const shift = job.shifts.find(shift => shift.roles.some(role => role.id === target));
    const role = shift?.roles.find(role => role.id === target);
    check(shift && role, 'Choose a role and shift for this job.');
    check(job.reviewStatus === 'approved', 'This job is not approved for staffing.');
    check(!shift.cancelledAt, 'This shift was cancelled.');
    if (action === 'apply' || action === 'offer' || action === 'confirm' || action === 'decline') {
      check(shiftIsUpcoming(shift) && !shift.closedAt, 'This shift has started. Staffing is closed.');
    }
    const available = slotsAvailable(role);
    const worker = action === 'offer' ? field('worker') : account.id;
    const application = db().prepare('SELECT status FROM applications WHERE requirement = ? AND worker = ?')
      .get(role.id, worker) as Pick<Application, 'status'> | undefined;
    const update = (status: Status) => db().prepare('UPDATE applications SET status = ? WHERE requirement = ? AND worker = ?')
      .run(status, role.id, worker);
    switch (action) {
      case 'apply':
        check(account.role === 'Worker', 'Only workers can express interest.');
        if (application) return;
        check(available > 0, 'There are no available slots for this job.');
        check(getWorkerProfile(account), 'Add your display name and primary work area before applying.');
        db().prepare("INSERT INTO applications (requirement, worker, status) VALUES (?, ?, 'interested')").run(role.id, worker);
        return;
      case 'offer':
        check(account.role === 'Operator', 'Only the operator can make offers.');
        if (application?.status === 'offered') return;
        check(application?.status === 'interested', 'Choose a worker who has expressed interest.');
        check(available > 0, 'There are no available slots.');
        check(!hasScheduleConflict(worker, role.id, shift), 'This worker already has an overlapping offer or confirmation.');
        update('offered');
        notify(worker, 'offer', `offer:${role.id}:${worker}`, id, role.id);
        return;
      case 'withdraw':
        check(account.role === 'Worker', 'Only the assigned worker can withdraw.');
        if (application?.status === 'withdrawn') return;
        check(application?.status === 'confirmed', 'You can only withdraw from your own confirmed assignment.');
        check(shiftIsUpcoming(shift), 'This shift has started. Contact the operator for help.');
        db().prepare("UPDATE applications SET status = 'withdrawn', withdrawn_at = ? WHERE requirement = ? AND worker = ?")
          .run(new Date().toISOString(), role.id, worker);
        const key = `withdrawal:${role.id}:${worker}`;
        notify(job.owner, 'withdrawal', key, id, role.id);
        for (const operator of db().prepare("SELECT id FROM user WHERE role = 'Operator'").all()) {
          notify(String(operator.id), 'withdrawal', key, id, role.id);
        }
        return;
      case 'confirm':
      case 'decline': {
        check(account.role === 'Worker', 'Only the worker can respond to their offer.');
        const status = action === 'confirm' ? 'confirmed' : 'declined';
        if (application?.status === status) return;
        check(application?.status === 'offered', 'You need an outstanding offer to respond.');
        if (status === 'confirmed') {
          check(role.confirmed < role.needed, 'This role is already filled.');
          check(!hasScheduleConflict(worker, role.id, shift), 'You already have an overlapping offer or confirmation.');
        }
        const hadRoomAccess = status === 'confirmed' && job.room !== null && canAccessRoom(account, id);
        update(status);
        if (status === 'confirmed') {
          const filled = job.shifts.every(segment => segment.cancelledAt || segment.roles.every(requirement =>
            requirement.confirmed + Number(requirement.id === role.id) >= requirement.needed));
          if (!job.room) {
            db().prepare('INSERT INTO rooms (job) VALUES (?)').run(id);
            if (!filled) notify(job.owner, 'room-access', 'room-opened:' + id, id);
          }
          // Rooms created before early onboarding opened only after full staffing.
          const previouslyReady = filled && job.room !== null && db().prepare(
            'SELECT 1 WHERE EXISTS (SELECT 1 FROM notifications WHERE recipient = ? AND eventKey = ?) ' +
            'OR NOT EXISTS (SELECT 1 FROM notifications WHERE recipient = ? AND eventKey = ?)',
          ).get(job.owner, 'room-ready:' + id, job.owner, 'room-opened:' + id);
          if (filled && !previouslyReady) notifyRoomReady(id, job.owner);
          else {
            if (!hadRoomAccess) notify(worker, 'room-access', `room-access:${role.id}:${worker}`, id, role.id);
            if (filled) notify(job.owner, 'coverage-restored', `coverage:${role.id}:${worker}`, id, role.id);
          }
        }
        return;
      }
      default:
        throw new ActionError('Choose a supported action.');
    }
  });
}
export function actionError(error: unknown): string {
  if (error instanceof ActionError) return error.message;
  throw error;
}
