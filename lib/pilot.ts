import { db } from './database.mjs';
import { notify, notifyRoomReady } from './coordination';
import { crewReady, listJobs, shiftIsUpcoming, type Account } from './db';
import { createSettlements } from './settlement-schema.mjs';
import { transaction } from './transaction';

export const issueCategories = ['Incorrect instructions', 'Missing attendance', 'Payment discrepancy', 'Other'];
type Request = { job: number; reason: string; requestedAt: string };
type Issue = {
  id: number; job: number; title: string; category: string; body: string; createdAt: string; resolution: string | null; resolvedAt: string | null;
};
type OperatorIssue = Issue & { reporterName: string; internalNote: string | null };

export function pendingCancellations(account: Account) {
  if (account.role === 'Worker') return [];
  const statement = db().prepare(`SELECT cancellation_requests.job, reason, requestedAt FROM cancellation_requests JOIN jobs
    ON jobs.id = cancellation_requests.job WHERE resolvedAt IS NULL ${account.role === 'Customer' ? 'AND jobs.owner = ?' : ''}`);
  return (account.role === 'Customer' ? statement.all(account.id) : statement.all()) as Request[];
}

export function cancellationResponses(account: Account) {
  if (account.role !== 'Customer') return [];
  return db().prepare(`SELECT request.job, request.resolution FROM cancellation_requests AS request JOIN jobs ON jobs.id = request.job
    WHERE jobs.owner = ? AND request.resolvedAt IS NOT NULL
      AND request.id = (SELECT MAX(latest.id) FROM cancellation_requests AS latest WHERE latest.job = request.job)`).all(account.id) as
    { job: number; resolution: string }[];
}

export function reportableJobs(account: Account) {
  const scoped = account.role === 'Customer' ? 'jobs.owner = ?' : `EXISTS (
    SELECT 1 FROM applications JOIN requirements ON requirements.id = applications.requirement JOIN shifts ON shifts.id = requirements.shift
    WHERE shifts.job = jobs.id AND applications.worker = ? AND applications.status IN ('confirmed','withdrawn'))`;
  if (account.role === 'Operator') return [];
  return db().prepare(`SELECT jobs.id, jobs.title FROM jobs WHERE ${scoped} ORDER BY jobs.id DESC`).all(account.id) as { id: number; title: string }[];
}

export function myIssues(account: Account) {
  return db().prepare(`SELECT job_issues.id, job, jobs.title, job_issues.category, body, job_issues.createdAt, resolution, resolvedAt
    FROM job_issues JOIN jobs ON jobs.id = job_issues.job WHERE reporter = ? ORDER BY job_issues.id DESC`).all(account.id) as Issue[];
}

export function operatorIssues(account: Account) {
  if (account.role !== 'Operator') return [];
  return db().prepare(`SELECT job_issues.id, job, jobs.title, job_issues.category, body, job_issues.createdAt, resolution, resolvedAt, internalNote, user.name AS reporterName
    FROM job_issues JOIN jobs ON jobs.id = job_issues.job JOIN user ON user.id = job_issues.reporter
    ORDER BY resolvedAt IS NOT NULL, job_issues.id DESC`).all() as OperatorIssue[];
}

class PilotError extends Error {}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new PilotError(message);
}
export function pilotError(error: unknown) {
  if (error instanceof PilotError) return error.message;
  throw error;
}

export function performPilot(account: Account, form: FormData) {
  const field = (key: string) => String(form.get(key) ?? '').trim();
  const action = field('action');
  const jobId = Number(field('job'));
  const reason = field('reason');
  transaction(() => {
    const now = new Date().toISOString();
    if (action === 'report') {
      check(reportableJobs(account).some(job => job.id === jobId), 'You can report an issue only for your own job or assignment.');
      const category = field('category');
      const body = field('body');
      const key = field('key');
      check(issueCategories.includes(category) && body.length > 0 && body.length <= 2000, 'Choose a category and enter an issue of up to 2,000 characters.');
      check(/^[0-9a-f-]{36}$/i.test(key), 'Reload the form and try again.');
      const existing = db().prepare('SELECT job, body, category FROM job_issues WHERE reporter = ? AND requestKey = ?').get(account.id, key);
      if (existing) {
        check(existing.job === jobId && existing.body === body && existing.category === category, 'This request already recorded a different issue.');
        return;
      }
      db().prepare('INSERT INTO job_issues (job,reporter,category,body,requestKey,createdAt) VALUES (?,?,?,?,?,?)')
        .run(jobId, account.id, category, body, key, now);
      return;
    }
    if (action === 'resolve-issue') {
      check(account.role === 'Operator', 'Only the operator can resolve an issue.');
      const id = Number(field('issue'));
      const issue = db().prepare('SELECT job, reporter, resolvedAt FROM job_issues WHERE id = ?').get(id);
      check(issue, 'Issue unavailable.');
      if (issue.resolvedAt) return;
      const resolution = field('resolution');
      const note = field('note');
      check(resolution.length > 0 && resolution.length <= 2000 && note.length <= 2000, 'Enter a resolution and keep each field within 2,000 characters.');
      db().prepare('UPDATE job_issues SET resolvedAt=?, resolvedBy=?, resolution=?, internalNote=? WHERE id=?')
        .run(now, account.id, resolution, note || null, id);
      notify(String(issue.reporter), 'issue-resolved', 'issue:' + id, Number(issue.job));
      return;
    }

    const job = listJobs(account).find(item => item.id === jobId);
    check(job, 'Job unavailable.');
    if (action === 'request-cancellation') {
      check(account.role === 'Customer' && job.owner === account.id, 'Only the posting customer can request cancellation.');
      check(job.shifts.some(shiftIsUpcoming) && job.reviewStatus !== 'declined', 'There are no upcoming shifts to cancel.');
      check(reason.length <= 500, 'Keep the request reason within 500 characters.');
      db().prepare(`INSERT INTO cancellation_requests (job,reason,requestedAt) VALUES (?,?,?)
        ON CONFLICT DO NOTHING`).run(jobId, reason || 'Customer requested cancellation.', now);
      return;
    }

    check(account.role === 'Operator', 'Only the operator can review or cancel jobs.');
    if (action === 'review') {
      const decision = field('decision');
      check(['approved','changes','declined'].includes(decision), 'Choose a review decision.');
      check(job.reviewStatus === 'pending' && String(job.reviewVersion) === field('version'), 'This submission has already changed.');
      check(job.shifts.some(shiftIsUpcoming), 'There are no upcoming shifts to publish.');
      check(reason.length <= 500 && (decision === 'approved' || reason.length > 0), 'Enter a reason of up to 500 characters.');
      db().prepare('UPDATE jobs SET review_status=?, review_reason=? WHERE id=?').run(decision, reason || null, jobId);
      notify(job.owner, 'review', 'review:' + jobId + ':' + job.reviewVersion, jobId);
      return;
    }
    check(action === 'cancel-shifts' || action === 'dismiss-cancellation', 'Choose a pilot action.');
    check(reason.length > 0 && reason.length <= 500, 'Enter a reason of up to 500 characters.');
    const settleRequest = () => db().prepare('UPDATE cancellation_requests SET resolvedAt=?, resolution=?, resolvedBy=? WHERE job=? AND resolvedAt IS NULL')
      .run(now, reason, account.id, jobId);
    if (action === 'dismiss-cancellation') {
      settleRequest();
      return;
    }
    const target = field('shift');
    check(job.reviewStatus === 'approved' || target === 'all', 'Cancel all upcoming shifts for an unpublished job.');
    const selected = target === 'all' ? job.shifts.filter(shiftIsUpcoming) : job.shifts.filter(shift => shift.id === Number(target));
    if (target !== 'all') check(selected.length === 1, 'Choose a shift from this job.');
    const fresh = selected.filter(shift => !shift.cancelledAt);
    if (!fresh.length) return;
    check(fresh.every(shift => !shift.closedAt && shiftIsUpcoming(shift)), 'Only upcoming shifts can be cancelled.');
    const recipients = new Set([job.owner]);
    const insert = db().prepare('INSERT INTO shift_cancellations (shift,reason,cancelledAt,cancelledBy) VALUES (?,?,?,?)');
    const people = db().prepare(`SELECT DISTINCT worker FROM applications JOIN requirements ON requirements.id=applications.requirement
      WHERE requirements.shift=? AND applications.status IN ('interested','offered','confirmed')`);
    for (const shift of fresh) {
      insert.run(shift.id, reason, now, account.id);
      for (const row of people.all(shift.id)) recipients.add(String(row.worker));
    }
    settleRequest();
    if (job.reviewStatus !== 'approved') {
      db().prepare("UPDATE jobs SET review_status='declined', review_reason=? WHERE id=?").run(reason, jobId);
    }
    const key = 'cancel:' + fresh.map(shift => shift.id).sort((a, b) => a - b).join(',');
    for (const recipient of recipients) notify(recipient, 'cancellation', key, jobId);
    const remainder = job.shifts.filter(shift => !shift.cancelledAt && !fresh.some(cancelled => cancelled.id === shift.id));
    if (!crewReady(job) && job.reviewStatus === 'approved' && remainder.some(shift => !shift.closedAt) &&
        remainder.every(shift => shift.roles.every(role => role.confirmed >= role.needed))) {
      db().prepare('INSERT OR IGNORE INTO rooms (job) VALUES (?)').run(jobId);
      notifyRoomReady(jobId, job.owner);
    }
    createSettlements(db(), jobId);
  });
}
