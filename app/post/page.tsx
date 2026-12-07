import { getTranslator } from '../../lib/language-server';
import { randomUUID } from 'node:crypto';
import { JobForm } from './job-form';
import { jobForRevision } from '../../lib/db';
import { pilotMode } from '../../lib/pilot-config';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireAccount } from '../../lib/session';
import { jobCategories } from '../../lib/jobs';
import { configuredFee } from '../../lib/settlements';
import { StaffingFields } from './staffing-fields';
import { Shell } from '../ui';

export default async function PostJob({ searchParams }: { searchParams: Promise<{ error?: string; edit?: string }> }) {
  const t = await getTranslator();
  const account = await requireAccount();
  if (account.role !== 'Customer') redirect('/');
  const { error, edit } = await searchParams;
  const job = edit ? jobForRevision(account, Number(edit)) : undefined;
  if (edit && !job) notFound();
  const submitLabel = job ? 'Resubmit for review' : pilotMode() ? t('Submit for review') : 'Post job';
  return <Shell account={account} current="post">
    <div className="form-heading"><Link href="/" className="back-link">{t('My jobs')}</Link><h1>{job ? 'Revise job' : t('Post a job')}</h1></div>
    {error && <p role="alert" className="alert">{error}</p>}
    <JobForm submitLabel={submitLabel}>
      <input type="hidden" name="submissionId" value={randomUUID()} />
      <input type="hidden" name="action" value={job ? 'revise-job' : 'post'} />
      {job && <><input type="hidden" name="job" value={job.id} /><input type="hidden" name="reviewVersion" value={job.reviewVersion} />
        <p>Operator feedback {job.reviewReason}</p></>}
      <section className="post-section" aria-labelledby="job-details-heading">
        <h2 id="job-details-heading">{t('Job details')}</h2>
        <label>{t('Job title')}<input name="title" defaultValue={job?.title} required maxLength={100} placeholder="e.g. Unload a delivery truck" /></label>
        <label>{t('Area in Jamshedpur')}<input name="area" defaultValue={job?.area} required maxLength={80} placeholder="e.g. Bistupur" /></label>
        <label>{t('Description')}<textarea name="description" defaultValue={job?.description} required maxLength={2000} rows={2} placeholder="What do workers need to do?" /></label>
        <details className="post-options" open={!!job && (job.category !== 'Other' || !!job.address)}>
          <summary>Category and private address (optional)</summary>
          <label>Category<select name="category" defaultValue={job?.category ?? 'Other'}>
            {jobCategories.map(category => <option key={category}>{category}</option>)}
          </select></label>
          <label>Exact address<textarea name="address" defaultValue={job?.address} rows={2} maxLength={300} placeholder="Street address and building" />
            <small>Only visible in the private job room.</small>
          </label>
        </details>
      </section>
      <StaffingFields shiftAndPayLabel={t('Shift and pay')} fee={configuredFee()} initial={job?.shifts.map(shift => ({
        key: String(shift.id), name: shift.name, starts: shift.starts, ends: shift.ends,
        roles: shift.roles.map(role => ({ key: String(role.id), name: role.name, needed: String(role.needed), pay: (role.pay / 100).toFixed(2), skills: role.skills })),
      }))} />
    </JobForm>
  </Shell>;
}
