import { getLanguage, getTranslator } from '../../lib/language-server';
import Link from 'next/link';
import { formatAttendanceTime } from '../../lib/attendance';
import { notificationsFor } from '../../lib/coordination';
import { listApplications } from '../../lib/db';
import { requireAccount } from '../../lib/session';
import { Shell } from '../ui';

const labels = {
  offer: 'Shift offer',
  'room-ready': 'Job room ready',
  withdrawal: 'Replacement needed',
  'room-access': 'You can join the job room',
  cancellation: 'Shift cancellation',
  review: 'Job review decision',
  'issue-resolved': 'Your issue was resolved',
  'coverage-restored': 'Full coverage restored',
};
const applicationLabels = {
  interested: 'Interested',
  offered: 'Offer received',
  expired: 'Offer expired',
  confirmed: 'Confirmed',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  cancelled: 'Cancelled',
};

export default async function NotificationsPage() {
  const t = await getTranslator();
  const language = await getLanguage();
  const account = await requireAccount();
  const inbox = notificationsFor(account);
  const applications = new Map(listApplications(account).map(item => [item.requirement, item.status]));
  return <Shell account={account} current="notifications">
    <div className="form-heading"><h1>{t('Notifications')}</h1></div>
    {inbox.length === 0 && <div className="empty">{t("No notifications yet.")}</div>}
    <ul className="notification-list">
      {inbox.map(item => {
        const status = item.requirement === null ? undefined : applications.get(item.requirement);
        return <li className="room-panel notification-item" key={item.id}>
          <div className="notification-meta">
            <time dateTime={item.createdAt}>{formatAttendanceTime(item.createdAt, language)}</time>
            {!item.readAt && <span className="badge open">{t("Unread")}</span>}
          </div>
          <h2>{t(labels[item.kind])}</h2>
          <p>{item.title}{item.roleName && ' · ' + item.roleName}{item.shiftName && ' · ' + item.shiftName}</p>
          {item.kind === 'offer' && <p><strong>{status ? t(applicationLabels[status]) : t("Offer unavailable")}</strong></p>}
          <div className="responses">
            <Link prefetch={false} className="button secondary" href={'/notifications/' + item.id}>
              {item.kind === 'offer' ? t("View offer") : item.kind === 'issue-resolved' ? t("View resolution") : ['withdrawal', 'review', 'cancellation'].includes(item.kind) ? t("View job") : t("Open job room")}
            </Link>
            {!item.readAt && <form method="post" action="/api/notifications">
              <input type="hidden" name="id" value={item.id} />
              <button className="button secondary">{t("Mark as read")}</button>
            </form>}
          </div>
        </li>;
      })}
    </ul>
  </Shell>;
}
