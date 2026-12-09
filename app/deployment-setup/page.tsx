
import { getTranslator } from "../../lib/language-server";
import Link from 'next/link';
import { notFound } from 'next/navigation';

export default async function DeploymentSetup() {
  const t = await getTranslator();
  if (process.env.CREWLOCAL_VERCEL_MODE !== '1') notFound();
  return <main className="auth-screen">
    <div className="form-heading">
      <h1>{t("The Crew People is awaiting setup")}</h1>
      <p>{t("The pilot database or runtime settings are unavailable. Ask the pilot owner to check the deployment.")}</p>
    </div>
    <p>{t("If you manage this deployment, follow the Vercel setup steps in the runbook.")}</p>
    <p className="account-link"><Link href="https://github.com/AniruddhAlexanderKumar/crewlocal/blob/main/docs/technical-runbook.md#vercel">{t("Deployment runbook")}</Link></p>
  </main>;
}
