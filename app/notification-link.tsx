'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell } from 'lucide-react';
import { useEffect, useState } from 'react';

export function NotificationLink({ initialUnread, selected }: { initialUnread: number; selected: boolean }) {
  const [unread, setUnread] = useState(initialUnread);
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    let pending = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch('/api/notifications', { cache: 'no-store', signal: controller.signal });
        if (!response.ok || controller.signal.aborted) return;
        const data = await response.json() as { unread: number };
        if (controller.signal.aborted) return;
        setUnread(data.unread);
        if (pathname === '/notifications') router.refresh();
      } catch {
        // Keep the last known count when offline.
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(refresh, 10_000);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [initialUnread, pathname, router]);
  return <Link href="/notifications" prefetch={false} aria-current={selected ? 'page' : undefined}
    aria-label={unread ? 'Notifications, ' + unread + ' unread' : 'Notifications'}>
    <Bell size={18} />Notifications{unread > 0 && <span className="notification-count">{unread}</span>}
  </Link>;
}
