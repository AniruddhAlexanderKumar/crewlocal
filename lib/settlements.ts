import { db } from './database.mjs';
import { parseInr } from './money';
import { refreshSettlementLines } from './settlement-schema.mjs';
import { transaction } from './transaction';
import type { Account } from './db';

export const paymentMethods = ['Cash', 'UPI', 'Bank transfer', 'Other'];
export const todayIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

export function configuredFee() {
  const fee = parseInr(process.env.CREWLOCAL_OPERATOR_FEE_INR?.trim() || '0');
  if (fee === null) throw new Error('CREWLOCAL_OPERATOR_FEE_INR must be a nonnegative INR amount with up to two decimal places.');
  return fee;
}

type Settlement = {
  job: number; title: string; owner: string; fee: number; revision: number; needsReview: number;
  finalTotal: number | null; finalizedAt: string | null;
};

type Line = {
  id: number; worker: string; workerName: string; roleName: string; shiftName: string; starts: string;
  agreedPay: number; prefill: number; amount: number; reason: string | null; outcome: 'withdrawn' | 'no_show' | 'checked_out';
  adjustment: number; paid: number;
};

type Payment = {
  id: number; line: number | null; amount: number; paidOn: string; method: string; reference: string | null;
  reversalOf: number | null; reason: string | null; reversed: number; actor: string; recordedAt: string;
};

type Adjustment = {
  id: number; line: number; attendanceEvent: number | null; suggested: number; amount: number | null;
  reason: string | null; approvedAt: string | null; actor: string | null;
};

function settlement(job: number) {
  return db().prepare('SELECT settlements.*, jobs.title, jobs.owner FROM settlements JOIN jobs ON jobs.id = settlements.job WHERE settlements.job = ?')
    .get(job) as Settlement | undefined;
}

function lines(job: number, worker?: string) {
  const statement = db().prepare(`SELECT line.*, COALESCE(worker_profiles.display_name, worker.name) AS workerName, requirements.name AS roleName, shifts.name AS shiftName, shifts.starts,
    COALESCE((SELECT SUM(adjustment.amount) FROM settlement_adjustments AS adjustment WHERE adjustment.line = line.id), 0) AS adjustment,
    COALESCE((SELECT SUM(payment.amount) FROM settlement_payments AS payment WHERE payment.line = line.id), 0) AS paid
    FROM settlement_lines AS line JOIN user AS worker ON worker.id = line.worker
    LEFT JOIN worker_profiles ON worker_profiles.worker = worker.id
    JOIN requirements ON requirements.id = line.requirement JOIN shifts ON shifts.id = requirements.shift
    WHERE line.job = ? ${worker === undefined ? '' : 'AND line.worker = ?'} ORDER BY workerName, worker.id, shifts.starts, line.id`);
  return (worker === undefined ? statement.all(job) : statement.all(job, worker)) as Line[];
}

function adjustments(job: number) {
  return db().prepare(`SELECT item.*, user.name AS actor FROM settlement_adjustments AS item
    LEFT JOIN user ON user.id = item.approvedBy WHERE item.job = ? ORDER BY item.id`).all(job) as Adjustment[];
}

function unfilled(job: number) {
  return db().prepare(`SELECT shifts.name AS shiftName, requirements.name AS roleName, requirements.needed AS planned,
    requirements.needed - COUNT(applications.worker) AS slots
    FROM requirements JOIN shifts ON shifts.id = requirements.shift
    LEFT JOIN applications ON applications.requirement = requirements.id AND applications.status = 'confirmed'
    WHERE shifts.job = ? AND NOT EXISTS (SELECT 1 FROM shift_cancellations WHERE shift = shifts.id) GROUP BY requirements.id HAVING slots > 0 ORDER BY shifts.starts, requirements.id`).all(job) as
    { shiftName: string; roleName: string; planned: number; slots: number }[];
}

function payments(job: number, customerOnly = false) {
  return db().prepare(`SELECT payment.*, user.name AS actor,
    EXISTS (SELECT 1 FROM settlement_payments AS reversal WHERE reversal.reversalOf = payment.id) AS reversed
    FROM settlement_payments AS payment JOIN user ON user.id = payment.recordedBy
    WHERE payment.job = ? ${customerOnly ? 'AND payment.line IS NULL' : ''} ORDER BY payment.id DESC`).all(job) as Payment[];
}

function sum(job: number, table: 'settlement_lines' | 'settlement_adjustments' | 'settlement_payments', predicate = '') {
  return Number(db().prepare(`SELECT COALESCE(SUM(amount),0) AS amount FROM ${table} WHERE job = ? ${predicate}`).get(job)?.amount);
}

function bill(record: Settlement) {
  const original = record.finalTotal ?? sum(record.job, 'settlement_lines') + record.fee;
  return { original, total: original + sum(record.job, 'settlement_adjustments'),
    paid: sum(record.job, 'settlement_payments', 'AND line IS NULL') };
}

export function workerSettlementJobs(account: Account) {
  if (account.role !== 'Worker') return new Set<number>();
  const rows = db().prepare(`SELECT DISTINCT settlement_lines.job FROM settlement_lines JOIN settlements ON settlements.job = settlement_lines.job
    WHERE worker = ? AND finalizedAt IS NOT NULL`).all(account.id) as { job: number }[];
  return new Set(rows.map(row => Number(row.job)));
}

export function getSettlement(account: Account, job: number) {
  return transaction(() => {
    const record = settlement(job);
    if (!record) return;
    if (account.role === 'Operator') {
      const cancellations = db().prepare('SELECT shifts.name, shift_cancellations.reason FROM shifts JOIN shift_cancellations ON shift_cancellations.shift = shifts.id WHERE shifts.job = ?')
        .all(job) as { name: string; reason: string }[];
      return { role: 'Operator' as const, record, cancellations, bill: bill(record), lines: lines(job), payments: payments(job), adjustments: adjustments(job), unfilled: unfilled(job) };
    }
    if (account.role === 'Customer' && record.owner === account.id) {
      if (!record.finalizedAt) return { role: 'Customer' as const, title: record.title, pending: true as const };
      return { role: 'Customer' as const, title: record.title, pending: false as const, fee: record.fee, bill: bill(record), payments: payments(job, true) };
    }
    if (account.role === 'Worker' && record.finalizedAt) {
      const own = lines(job, account.id);
      if (own.length) return { role: 'Worker' as const, title: record.title, lines: own.map(line => ({
        id: line.id, roleName: line.roleName, shiftName: line.shiftName, starts: line.starts, amount: line.amount,
        adjustment: line.adjustment, paid: line.paid, outcome: line.outcome,
      })) };
    }
  }, 'read');
}

export function attendanceSettlementChange(job: number, requirement: number, worker: string, event: number | bigint, suggested: number) {
  const record = settlement(job);
  if (!record) return;
  if (!record.finalizedAt) {
    db().prepare('UPDATE settlements SET needsReview = 1, revision = revision + 1 WHERE job = ?').run(job);
    return;
  }
  const line = db().prepare('SELECT id FROM settlement_lines WHERE job = ? AND requirement = ? AND worker = ?').get(job, requirement, worker);
  if (line) db().prepare('INSERT INTO settlement_adjustments (job,line,attendanceEvent,suggested) VALUES (?,?,?,?)')
    .run(job, line.id, event, suggested);
}

class SettlementError extends Error {}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new SettlementError(message);
}
export function settlementError(error: unknown) {
  if (error instanceof SettlementError) return error.message;
  throw error;
}

function paymentDate(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value > todayIst()) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function validReason(reason: string) {
  check(reason.length > 0 && reason.length <= 500, 'Enter a reason of up to 500 characters.');
}

function validKey(key: string) {
  check(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key), 'Reload this form and try again.');
}

type Field = (key: string) => string;
function updateDraft(record: Settlement, account: Account, action: string, field: Field, now: string) {
  if (action === 'finalize' && record.finalizedAt) return;
  check(!record.finalizedAt, 'This settlement has already been finalized.');
  check(field('revision') === String(record.revision), 'The draft changed. Review the latest amounts.');
  if (action === 'recalculate') {
    refreshSettlementLines(db(), record.job);
    db().prepare('UPDATE settlements SET needsReview = 0, revision = revision + 1 WHERE job = ?').run(record.job);
    return;
  }
  check(!record.needsReview, 'Recalculate the draft before editing or finalizing.');
  if (action === 'finalize') {
    const cancelled = db().prepare('SELECT 1 FROM shifts JOIN shift_cancellations ON shift_cancellations.shift = shifts.id WHERE shifts.job = ?').get(record.job);
    check(!cancelled || field('reviewCancellations') === 'yes', 'Review the cancelled shifts before finalizing.');
    const total = bill(record).total;
    check(Number.isSafeInteger(total), 'The bill total is too large.');
    db().prepare('UPDATE settlements SET finalTotal = ?, finalizedAt = ?, finalizedBy = ? WHERE job = ?')
      .run(total, now, account.id, record.job);
    return;
  }
  const line = lines(record.job).find(item => item.id === Number(field('line')));
  check(line, 'Choose a payout line from this settlement.');
  const amount = parseInr(field('amount'));
  check(amount !== null, 'Enter a nonnegative INR amount.');
  const reason = field('reason');
  if (amount !== line.prefill) validReason(reason);
  check(Number.isSafeInteger(bill(record).total - line.amount + amount), 'The bill total is too large.');
  db().prepare('UPDATE settlement_lines SET amount = ?, reason = ? WHERE id = ?').run(amount, amount === line.prefill ? null : reason, line.id);
  db().prepare('UPDATE settlements SET revision = revision + 1 WHERE job = ?').run(record.job);
}

function applyAdjustment(record: Settlement, account: Account, action: string, field: Field, now: string) {
  const amount = parseInr(field('amount'), true);
  check(amount !== null, 'Enter an INR adjustment amount. Use a minus sign to reduce it.');
  const reason = field('reason');
  validReason(reason);
  const adjustmentId = Number(field('adjustment'));
  const item = action === 'approve-adjustment' ? adjustments(record.job).find(item => item.id === adjustmentId) : undefined;
  const key = field('key').toLowerCase();
  if (action === 'approve-adjustment') {
    check(item, 'Choose a linked adjustment from this settlement.');
    if (item.approvedAt) {
      check(item.amount === amount && item.reason === reason, 'This adjustment was already recorded.');
      return;
    }
    check(!adjustments(record.job).some(other => other.line === item.line && other.id < item.id && !other.approvedAt),
      'Review earlier adjustments for this assignment first.');
  } else {
    validKey(key);
    const prior = db().prepare('SELECT line, amount, reason FROM settlement_adjustments WHERE job = ? AND requestKey = ?').get(record.job, key);
    if (prior) {
      check(prior.line === Number(field('line')) && prior.amount === amount && prior.reason === reason, 'This request already recorded a different adjustment.');
      return;
    }
  }
  const line = lines(record.job).find(line => line.id === (item?.line ?? Number(field('line'))));
  check(line, 'Choose a payout line from this settlement.');
  const payout = line.amount + line.adjustment + amount;
  check(Number.isSafeInteger(payout) && payout >= 0 && Number.isSafeInteger(bill(record).total + amount), 'This adjustment would put the payout or bill outside its allowed range.');
  if (item) {
    db().prepare('UPDATE settlement_adjustments SET amount = ?, reason = ?, approvedBy = ?, approvedAt = ? WHERE id = ?')
      .run(amount, reason, account.id, now, item.id);
  } else {
    db().prepare('INSERT INTO settlement_adjustments (job,line,requestKey,suggested,amount,reason,approvedBy,approvedAt) VALUES (?,?,?,?,?,?,?,?)')
      .run(record.job, line.id, key, amount, amount, reason, account.id, now);
  }
}

function recordPayment(record: Settlement, account: Account, field: Field, now: string) {
  const lineId = field('line') === '' ? null : Number(field('line'));
  const amount = parseInr(field('amount'));
  const date = field('paidOn');
  const method = field('method');
  const reference = field('reference') || null;
  const key = field('key').toLowerCase();
  validKey(key);
  check(amount !== null && amount > 0, 'Enter a positive payment amount.');
  check(paymentDate(date), 'Enter a valid payment date up to today in IST.');
  check(paymentMethods.includes(method) && (!reference || reference.length <= 120), 'Choose a payment method and keep the reference within 120 characters.');
  const prior = db().prepare('SELECT line, amount, paidOn, method, reference FROM settlement_payments WHERE job = ? AND requestKey = ?')
    .get(record.job, key);
  if (prior) {
    check(prior.line === lineId && prior.amount === amount && prior.paidOn === date && prior.method === method && prior.reference === reference,
      'This request already recorded a different payment.');
    return;
  }
  const customer = bill(record);
  let outstanding = customer.total - customer.paid;
  if (lineId !== null) {
    const line = lines(record.job).find(item => item.id === lineId);
    check(line, 'Choose a worker payout from this settlement.');
    outstanding = line.amount + line.adjustment - line.paid;
  }
  check(amount <= outstanding, 'That amount exceeds the outstanding balance.');
  db().prepare('INSERT INTO settlement_payments (job,line,amount,paidOn,method,reference,requestKey,recordedBy,recordedAt) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(record.job, lineId, amount, date, method, reference, key, account.id, now);
}

function reversePayment(record: Settlement, account: Account, field: Field, now: string) {
  const id = Number(field('payment'));
  const payment = payments(record.job).find(item => item.id === id);
  check(payment && payment.reversalOf === null, 'Choose an original payment to reverse.');
  const reason = field('reason');
  validReason(reason);
  const prior = db().prepare('SELECT reason FROM settlement_payments WHERE reversalOf = ?').get(id);
  if (prior) {
    check(prior.reason === reason, 'This payment has already been reversed.');
    return;
  }
  db().prepare('INSERT INTO settlement_payments (job,line,amount,paidOn,method,requestKey,reversalOf,reason,recordedBy,recordedAt) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(record.job, payment.line, -payment.amount, todayIst(), payment.method, 'reversal:' + id, id, reason, account.id, now);
}

export function performSettlement(account: Account, job: number, form: FormData) {
  check(account.role === 'Operator', 'Only the operator can update a settlement.');
  const field: Field = name => String(form.get(name) ?? '').trim();
  const action = field('action');
  transaction(() => {
    const record = settlement(job);
    check(record, 'Settlement unavailable.');
    const now = new Date().toISOString();
    if (action === 'recalculate' || action === 'finalize' || action === 'draft-amount') {
      updateDraft(record, account, action, field, now);
      return;
    }
    check(record.finalizedAt, 'Finalize the settlement before recording payments or adjustments.');
    switch (action) {
      case 'record-payment': recordPayment(record, account, field, now); return;
      case 'reverse-payment': reversePayment(record, account, field, now); return;
      case 'approve-adjustment':
      case 'add-adjustment': applyAdjustment(record, account, action, field, now); return;
      default: throw new SettlementError('Choose a settlement action.');
    }
  });
}
