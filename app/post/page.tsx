import { randomUUID } from 'node:crypto';
import { JobForm } from './job-form';
import { jobForRevision } from '../../lib/db';
import { pilotMode } from '../../lib/pilot-config';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Plus } from 'lucide-react';
import { requireAccount } from '../../lib/session';
import { jobCategories } from '../../lib/jobs';
import { configuredFee } from '../../lib/settlements';
import { StaffingFields } from './staffing-fields';
import { Shell } from '../ui';

export default async function PostJob({ searchParams }: { searchParams: Promise<{ error?: string; edit?: string }> }) {
  const account = await requireAccount();
  if (account.role !== 'Customer') redirect('/');
  const { error, edit } = await searchParams;
  const job = edit ? jobForRevision(account, Number(edit)) : undefined;
  if (edit && !job) notFound();
  const submitLabel = job ? 'Resubmit for review' : pilotMode() ? 'Submit for review' : 'Post job';
  return <Shell account={account} current="post">
    <div className="form-heading"><Link href="/" className="back-link">My jobs</Link><h1>{job ? 'Revise job' : 'Post a job'}</h1><p>Share the task, shift and pay with workers in Jamshedpur.</p></div>
    {error && <p role="alert" className="alert">{error}</p>}
    <JobForm>
      <input type="hidden" name="submissionId" value={randomUUID()} />
      <input type="hidden" name="action" value={job ? 'revise-job' : 'post'} />
      {job && <><input type="hidden" name="job" value={job.id} /><input type="hidden" name="reviewVersion" value={job.reviewVersion} />
        <p>Operator feedback {job.reviewReason}</p></>}
      <label>Job title<input name="title" defaultValue={job?.title} required maxLength={100} placeholder="e.g. Unload a delivery truck" /></label>
      <label>Category<select name="category" defaultValue={job?.category ?? 'Other'}>
        {jobCategories.map(category => <option key={category}>{category}</option>)}
      </select></label>
      <label>Description<textarea name="description" defaultValue={job?.description} required maxLength={2000} rows={4} placeholder="What should the crew do during the shift?" /></label>
      <label>Area in Jamshedpur<input name="area" defaultValue={job?.area} required maxLength={80} placeholder="e.g. Bistupur" /></label>
      <StaffingFields fee={configuredFee()} initial={job?.shifts.map(shift => ({
        key: String(shift.id), name: shift.name, starts: shift.starts, ends: shift.ends,
        roles: shift.roles.map(role => ({ key: String(role.id), name: role.name, needed: String(role.needed), pay: (role.pay / 100).toFixed(2), skills: role.skills })),
      }))} />
      <details className="withdrawal" open={!!job?.address}>
        <summary>Add a private job address</summary>
        <label>Exact address (optional, private)<textarea name="address" defaultValue={job?.address} rows={2} maxLength={300} placeholder="Street address and building" />
          <small>The exact address appears in the private job room.</small>
        </label>
      </details>
      <button className="button primary"><Plus size={18} />{submitLabel}</button>
    </JobForm>
  </Shell>;
}
