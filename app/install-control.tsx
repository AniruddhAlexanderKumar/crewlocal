'use client';

import { useTranslator } from "./client-language";

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

const InstallContext = createContext<{ installed: boolean; prompt?: () => void }>({ installed: false });

export function InstallProvider({ children }: { children: ReactNode }) {
  const [install, setInstall] = useState<InstallEvent>();
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)');
    const ios = navigator as Navigator & { standalone?: boolean };
    const sync = () => setInstalled(standalone.matches || ios.standalone === true);
    const complete = () => { setInstalled(true); setInstall(undefined); };
    const offer = (event: Event) => {
      event.preventDefault();
      setInstall(event as InstallEvent);
    };
    sync();
    standalone.addEventListener('change', sync);
    window.addEventListener('appinstalled', complete);
    window.addEventListener('beforeinstallprompt', offer);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => {
      standalone.removeEventListener('change', sync);
      window.removeEventListener('appinstalled', complete);
      window.removeEventListener('beforeinstallprompt', offer);
    };
  }, []);

  const prompt = install && (() => {
    setInstall(undefined);
    void install.prompt().catch(() => {});
  });
  return <InstallContext.Provider value={{ installed, prompt }}>{children}</InstallContext.Provider>;
}

export function InstallControl({ homepage = false }: { homepage?: boolean }) {
  const t = useTranslator();
  const { installed, prompt } = useContext(InstallContext);
  const [showHelp, setShowHelp] = useState(false);

  if (installed || (!homepage && !prompt)) return null;
  return <>
    <button className={homepage ? 'landing-ghost landing-install-button' : 'button secondary'} type="button"
      aria-expanded={!prompt && homepage ? showHelp : undefined}
      aria-controls={!prompt && homepage ? 'homepage-install-help' : undefined}
      onClick={() => {
        if (prompt) {
          setShowHelp(false);
          prompt();
        } else setShowHelp(!showHelp);
      }}>
      <Download size={16} aria-hidden="true" /> {t("Install The Crew People")} </button>
    {homepage && <div id="homepage-install-help" className="landing-install-help" hidden={!showHelp || !!prompt}>
      <p><strong>{t("iPhone or iPad")}</strong> {t("· In Safari, tap Share, then Add to Home Screen.")}</p>
      <p><strong>{t("Android or desktop")}</strong> {t("· Open your browser menu and choose Install app or Add to Home screen, if available.")}</p>
    </div>}
  </>;
}
