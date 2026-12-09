
import { getTranslator } from "../../../lib/language-server";
import Link from 'next/link';

export default async function SettlementUnavailable() {
  const t = await getTranslator();
  return <main className="missing">
    <h1>{t("Settlement unavailable")}</h1>
    <p>{t("Check that the job has closed and that you are signed in to the account associated with the bill or payout.")}</p>
    <Link href="/" className="button primary">{t("Back to workspace")}</Link>
  </main>;
}
