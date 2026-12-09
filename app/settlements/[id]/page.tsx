import { getLanguage, getTranslator } from '../../../lib/language-server';
import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatAttendanceTime } from '../../../lib/attendance';
import { formatInr } from '../../../lib/money';
import { activeAccount } from '../../../lib/session';
import { getSettlement, paymentMethods, todayIst } from '../../../lib/settlements';
import { Shell } from '../../ui';

type Data = NonNullable<ReturnType<typeof getSettlement>>;
type OperatorData = Extract<Data, { role: 'Operator' }>;
type Payment = OperatorData['payments'][number];

const outcomes = { checked_out: 'Checked out', no_show: 'No-show', withdrawn: 'Withdrawn' };
const pathFor = (job: number) => '/api/settlements/' + job;

async function MoneyTotals({ values }: { values: [string, number][] }) {
  const t = await getTranslator();
  return <dl className="money-totals">{values.map(([label, amount]) =>
    <div key={label}><dt>{t(label)}</dt><dd>{formatInr(amount)}</dd></div>)}</dl>;
}

function Balance({ total, paid }: { total: number; paid: number }) {
  return <MoneyTotals values={[
    ['Total due', total], ['Recorded paid', paid],
    paid > total ? ['Overpaid', paid - total] : ['Remaining', total - paid],
  ]} />;
}

async function PaymentForm({ job, line, remaining }: { job: number; line?: number; remaining: number }) {
  const t = await getTranslator();
  if (remaining <= 0) return null;
  return <details className="withdrawal">
    <summary>{line === undefined ? t("Record customer receipt") : t("Record worker payout")}</summary>
    <form className="job-form settlement-form" method="post" action={pathFor(job)}>
      <input type="hidden" name="action" value="record-payment" />
      <input type="hidden" name="key" value={randomUUID()} />
      {line !== undefined && <input type="hidden" name="line" value={line} />}
      <label>{t("Amount (INR)")}<input name="amount" type="number" min=".01" step=".01" max={remaining / 100} required /></label>
      <label>{t("Payment date (IST)")}<input name="paidOn" type="date" defaultValue={todayIst()} max={todayIst()} required /></label>
      <label>{t("Method")}<select name="method">{paymentMethods.map(method => <option key={method} value={method}>{t(method)}</option>)}</select></label>
      <label>{t("Reference (optional)")}<input name="reference" maxLength={120} /></label>
      <button className="button primary">{t("Record payment")}</button>
    </form>
  </details>;
}

async function PaymentHistory({ rows, job }: { rows: Payment[]; job?: number }) {
  const t = await getTranslator();
  const language = await getLanguage();
  if (!rows.length) return <p>{t("No payments recorded.")}</p>;
  return <ul className="settlement-history">{rows.map(payment => <li key={payment.id}>
    <strong>{payment.reversalOf ? t("Reversal ·") : ''}{formatInr(payment.amount)}</strong> · {payment.paidOn} {t("IST ·")} {t(payment.method)}
    {payment.reference && <p>{t("Reference")} {payment.reference}</p>}
    {job !== undefined && <>
      <p>{t("Recorded by")} {payment.actor} · {formatAttendanceTime(payment.recordedAt, language)}</p>
      {payment.reason && <p>{t("Reason")} {payment.reason}</p>}
      {!payment.reversalOf && !payment.reversed && <details className="withdrawal">
        <summary>{t("Reverse this entry")}</summary>
        <form className="job-form settlement-form" method="post" action={pathFor(job)}>
          <input type="hidden" name="action" value="reverse-payment" />
          <input type="hidden" name="payment" value={payment.id} />
          <label>{t("Reason")}<textarea name="reason" rows={2} required maxLength={500} /></label>
          <button className="button secondary">{t("Record reversal")}</button>
        </form>
      </details>}
    </>}
  </li>)}</ul>;
}

async function AdjustmentForm({ job, line, adjustment, suggested }: { job: number; line: number; adjustment?: number; suggested?: number }) {
  const t = await getTranslator();
  return <form className="job-form settlement-form" method="post" action={pathFor(job)}>
    <input type="hidden" name="action" value={adjustment ? 'approve-adjustment' : 'add-adjustment'} />
    <input type="hidden" name="line" value={line} />
    {adjustment ? <input type="hidden" name="adjustment" value={adjustment} /> : <input type="hidden" name="key" value={randomUUID()} />}
    <label>{t("Adjustment (INR)")}<input type="number" step=".01" name="amount" required defaultValue={suggested === undefined ? undefined : suggested / 100} /></label>
    <label>{t("Reason")}<textarea name="reason" rows={2} required maxLength={500} /></label>
    <button className="button secondary">{t("Record adjustment")}</button>
  </form>;
}

async function OperatorSettlement({ data }: { data: OperatorData }) {
  const t = await getTranslator();
  const language = await getLanguage();
  const { record, bill, lines, unfilled, payments, adjustments, cancellations } = data;
  const final = !!record.finalizedAt;
  const job = record.job;
  const groups = new Map<string, typeof lines>();
  for (const line of lines) groups.set(line.worker, [...(groups.get(line.worker) ?? []), line]);
  const revision = <input type="hidden" name="revision" value={record.revision} />;
  return <>
    <section className="room-panel money-panel">
      <h2>{t("Customer bill")}</h2>
      <MoneyTotals values={[[final ? 'Finalized worker pay' : 'Draft worker pay', bill.original - record.fee], ['Operator fee', record.fee],
        ...(final ? [['Original final bill', bill.original], ['Linked adjustments', bill.total - bill.original]] as [string, number][] : [['Draft total', bill.total]] as [string, number][])]} />
      {final ? <>
        <Balance total={bill.total} paid={bill.paid} />
        <PaymentForm job={job} remaining={bill.total - bill.paid} />
        <h3>{t("Receipt history")}</h3>
        <PaymentHistory rows={payments.filter(payment => payment.line === null)} job={job} />
      </> : <>
        {record.needsReview && <p role="status" className="alert">{t("Attendance changed. Recalculate and review this draft before finalizing.")}</p>}
        <form method="post" action={pathFor(job)}>
          {revision}
          {cancellations.length > 0 && !record.needsReview && <label className="pilot-check">
            <input type="checkbox" name="reviewCancellations" value="yes" required /> {t("I reviewed the cancelled shifts.")} </label>}
          {record.needsReview ? <button name="action" value="recalculate" className="button primary">{t("Recalculate draft")}</button>
            : <button name="action" value="finalize" className="button primary">{t("Finalize settlement")}</button>}
        </form>
      </>}
    </section>
    <section className="room-panel money-panel">
      <h2>{t("Attendance exceptions")}</h2>
      {cancellations.map((item, index) => <p key={index}>{t("Cancelled ·")} {item.name} · {item.reason}</p>)}
      {lines.filter(line => line.outcome !== 'checked_out').map(line =>
        <p key={line.id}>{t(outcomes[line.outcome])} · {line.workerName} · {line.shiftName} · {line.roleName}</p>)}
      {unfilled.map((item, index) => <p key={index}>{t("Unfilled ·")} {item.slots} {t("of")} {item.planned} · {item.shiftName} · {item.roleName}</p>)}
      {!cancellations.length && !unfilled.length && lines.every(line => line.outcome === 'checked_out') && <p>{t("No attendance exceptions.")}</p>}
    </section>
    <section className="room-panel money-panel">
      <h2>{t("Worker payouts")}</h2>
      {!lines.length && <p>{t("No assignments to reconcile.")}</p>}
      {[...groups.entries()].map(([worker, assignments]) => <section className="shift-group" key={worker}>
        <h3>{assignments[0].workerName}</h3>
        {assignments.map(line => {
          const linked = adjustments.filter(item => item.line === line.id);
          const oldestPending = linked.find(item => !item.approvedAt);
          return <div className="role-group" key={line.id}>
            <h4>{line.shiftName} · {line.roleName}</h4>
            <p>{line.starts.replace('T', ' ')} {t("IST ·")} {t(outcomes[line.outcome])}</p>
            <MoneyTotals values={[[ 'Agreed rate', line.agreedPay], ['Attendance prefill', line.prefill], [final ? 'Original payout' : 'Draft payout', line.amount]]} />
            {line.reason && <p>{t("Adjustment reason")} {line.reason}</p>}
            {!final && !record.needsReview && <details className="withdrawal">
              <summary>{t("Edit draft payout")}</summary>
              <form className="job-form settlement-form" method="post" action={pathFor(job)}>
                {revision}
                <input type="hidden" name="action" value="draft-amount" /><input type="hidden" name="line" value={line.id} />
                <label>{t("Amount (INR)")}<input name="amount" type="number" step=".01" min="0" defaultValue={line.amount / 100} required /></label>
                <label>{t("Reason if the amount differs from the prefill")}<textarea name="reason" rows={2} maxLength={500} /></label>
                <button className="button secondary">{t("Save draft amount")}</button>
              </form>
            </details>}
            {final && <>
              <Balance total={line.amount + line.adjustment} paid={line.paid} />
              {linked.map(item => <div className="withdrawal" key={item.id}>
                <strong>{item.attendanceEvent ? t("Attendance correction") : t("Payout correction")}</strong>
                {item.approvedAt ? <p>{formatInr(item.amount ?? 0)} · {item.actor} · {formatAttendanceTime(item.approvedAt, language)} · {item.reason}</p>
                  : <><p>{t("Pending review · Suggested")} {formatInr(item.suggested)}</p>
                    {item.id === oldestPending?.id && <AdjustmentForm job={job} line={line.id} adjustment={item.id} suggested={item.suggested} />}</>}
              </div>)}
              <details className="withdrawal"><summary>{t("Add linked payout correction")}</summary><AdjustmentForm job={job} line={line.id} /></details>
              <PaymentForm job={job} line={line.id} remaining={line.amount + line.adjustment - line.paid} />
              <PaymentHistory rows={payments.filter(payment => payment.line === line.id)} job={job} />
            </>}
          </div>;
        })}
      </section>)}
    </section>
  </>;
}

export default async function SettlementPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }>;
}) {
  const t = await getTranslator();
  const account = await activeAccount();
  const job = Number((await params).id);
  const data = account && Number.isSafeInteger(job) && job > 0 && getSettlement(account, job);
  if (!account || !data) notFound();
  const { error } = await searchParams;
  return <Shell account={account} current={data.role === 'Worker' ? 'applications' : 'jobs'}>
    <div className="form-heading">
      <Link href={data.role === 'Worker' ? '/?view=applications' : '/'} className="back-link">
        {data.role === 'Operator' ? t("Staffing desk") : data.role === 'Worker' ? t("My applications") : t("My jobs")}
      </Link>
      <h1>{t(data.role === 'Operator' ? 'Settlement' : data.role === 'Worker' ? 'My payouts' : 'Customer bill')}</h1>
      <p>{data.role === 'Operator' ? data.record.title : data.title}</p>
    </div>
    {data.role === 'Operator' && error && <p className="alert" role="alert">{t(error)}</p>}
    {data.role === 'Operator' && <OperatorSettlement data={data} />}
    {data.role === 'Customer' && <section className="room-panel money-panel">
      {data.pending ? <h2>{t("Bill pending operator review")}</h2> : <>
        <MoneyTotals values={[[ 'Operator fee', data.fee], ['Original final bill', data.bill.original],
          ['Linked adjustments', data.bill.total - data.bill.original]]} />
        <Balance total={data.bill.total} paid={data.bill.paid} />
        <h2>{t("Receipt history")}</h2><PaymentHistory rows={data.payments} />
      </>}
    </section>}
    {data.role === 'Worker' && data.lines.map(line => <section className="room-panel money-panel" key={line.id}>
      <h2>{line.shiftName} · {line.roleName}</h2><p>{line.starts.replace('T', ' ')} IST</p>
      <p>{line.amount + line.adjustment <= 0 ? t("No payout due") : line.paid >= line.amount + line.adjustment ? t("Paid")
        : line.paid > 0 ? t("Partially paid") : t("Awaiting payment")}</p>
      <Balance total={line.amount + line.adjustment} paid={line.paid} />
    </section>)}
  </Shell>;
}
