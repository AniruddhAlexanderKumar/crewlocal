import { cookies } from 'next/headers';
import { isLanguage, languageCookie, translate } from './languages';

export async function getLanguage() {
  const value = (await cookies()).get(languageCookie)?.value;
  return isLanguage(value) ? value : undefined;
}

export async function getTranslator() {
  const language = await getLanguage() ?? 'en';
  return (label: string) => translate(language, label);
}
