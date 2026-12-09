
import { getTranslator } from "../lib/language-server";
import Link from 'next/link';
export default async function NotFound() {
  const t = await getTranslator();
  return <main className="missing"><h1>{t("Job room unavailable")}</h1><p>{t("Rooms open for the posting customer, the operator and confirmed crew members once the crew is ready.")}</p><Link href="/" className="button primary">{t("Back to workspace")}</Link></main>;
}
