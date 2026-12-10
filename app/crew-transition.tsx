'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState, type ComponentProps } from 'react';

const arrivalKey = 'crew-transition-arrival';

export function animateNextPage() {
  try {
    sessionStorage.setItem(arrivalKey, String(Date.now()));
  } catch {
    // Navigation still works when storage is disabled.
  }
}

export function CrewLink(props: Omit<ComponentProps<typeof Link>, 'onNavigate'>) {
  return <Link {...props} onNavigate={() => window.dispatchEvent(new Event('crew-transition'))} />;
}

export function CrewTransition() {
  const [animation, setAnimation] = useState(0);
  useEffect(() => {
    const play = () => setAnimation(value => value + 1);
    window.addEventListener('crew-transition', play);
    const onSubmit = (event: SubmitEvent) => {
      if (!(event.target instanceof HTMLFormElement) || !event.target.matches('[data-crew-transition]')) return;
      animateNextPage();
    };
    document.addEventListener('submit', onSubmit);
    try {
      const requested = Number(sessionStorage.getItem(arrivalKey));
      sessionStorage.removeItem(arrivalKey);
      if (Date.now() - requested < 30_000) play();
    } catch {
      // Animations are optional.
    }
    return () => {
      window.removeEventListener('crew-transition', play);
      document.removeEventListener('submit', onSubmit);
    };
  }, []);

  return animation > 0 && <div className="crew-transition" aria-hidden="true" key={animation}>
    <Image src="/crew-mark.svg" width={48} height={48} alt="" />
  </div>;
}
