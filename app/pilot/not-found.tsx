
import { getTranslator } from "../../lib/language-server";
import Link from 'next/link';

export default async function PilotUnavailable() {
  const t = await getTranslator();
  return <main className="missing">
    <h1>{t("Pilot desk unavailable")}</h1>
    <p>{t("Only an operator can open the Pilot desk.")}</p>
    <Link href="/" className="button primary">{t("Back to workspace")}</Link>
  </main>;
}
