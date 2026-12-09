'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { translate, type Language } from '../lib/languages';

const LanguageContext = createContext<Language>('en');

export function LanguageProvider({ language, children }: { language: Language; children: ReactNode }) {
  return <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function useTranslator() {
  const language = useLanguage();
  return (message: string) => translate(language, message);
}
