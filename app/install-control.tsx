'use client';

import { useEffect, useState } from 'react';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

export function InstallControl() {
  const [install, setInstall] = useState<InstallEvent>();
  useEffect(() => {
    function offer(event: Event) {
      event.preventDefault();
      setInstall(event as InstallEvent);
    }
    window.addEventListener('beforeinstallprompt', offer);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => window.removeEventListener('beforeinstallprompt', offer);
  }, []);

  if (!install) return null;
  return <button className="button secondary" type="button" onClick={() => {
    setInstall(undefined);
    void install.prompt().catch(() => {});
  }}>Install CrewLocal</button>;
}
