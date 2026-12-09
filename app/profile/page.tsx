import { getTranslator } from '../../lib/language-server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getWorkerProfile } from '../../lib/db';
import { jobCategories } from '../../lib/jobs';
import { requireAccount } from '../../lib/session';
import { Shell } from '../ui';

export default async function Profile({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const t = await getTranslator();
  const account = await requireAccount();
  if (account.role !== 'Worker') redirect('/');
  const profile = getWorkerProfile(account);
  const { error, saved } = await searchParams;

  return <Shell account={account} current="profile">
    <div className="form-heading"><Link href="/" className="back-link">{t('Browse jobs')}</Link>
      <h1>{t("My worker profile")}</h1>
      <p>{t("To apply, add your display name and primary work area. The operator can see your profile after you apply.")}</p>
    </div>
    {error && <p role="alert" className="alert">{t(error)}</p>}
    {saved === '1' && <p role="status" className="notice">{t("Profile saved. You can now")} <Link className="back-link" href="/">{t("browse and apply for shifts")}</Link>.</p>}
    <form className="job-form" method="post" action="/api/action">
      <input type="hidden" name="action" value="profile" />
      <label>{t("Display name")}<input name="displayName" required maxLength={100} defaultValue={profile?.displayName ?? account.name} /></label>
      <label>{t("Primary work area")}<input name="workArea" required maxLength={80} defaultValue={profile?.workArea} placeholder={t("e.g. Bistupur")} /></label>
      <fieldset className="category-picker">
        <legend>{t("Preferred categories (optional)")}</legend>
        {jobCategories.map(category => <label key={category}>
          <input type="checkbox" name="categories" value={category} defaultChecked={profile?.categories.includes(category)} />{t(category)}
        </label>)}
      </fieldset>
      <label>{t("Skills (optional)")}<input name="skills" maxLength={300} defaultValue={profile?.skills} /></label>
      <label>{t("Experience summary (optional)")}<textarea name="experience" rows={3} maxLength={600} defaultValue={profile?.experience} /></label>
      <button className="button primary">{t("Save profile")}</button>
    </form>
  </Shell>;
}
