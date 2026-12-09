import hindi from './hindi.json';

export const languageCookie = 'crewlocal-language';

export const languages = [
  ['en', 'English'],
  ['hi', 'हिन्दी'],
] as const;

export type Language = typeof languages[number][0];

export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'hi';
}

export function translate(language: Language, label: string) {
  const dictionary: Readonly<Record<string, string>> = hindi;
  return language === 'hi' && Object.hasOwn(dictionary, label) ? dictionary[label] : label;
}
