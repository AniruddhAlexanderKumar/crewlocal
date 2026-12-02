import { db } from './database.mjs';
import type { Account } from './db';
import { transaction } from './transaction';

type NotificationKind = 'offer' | 'room-ready' | 'withdrawal' | 'room-access' | 'coverage-restored' | 'cancellation' | 'issue-resolved' | 'review';

const confirmedWorkers = `FROM applications JOIN requirements ON requirements.id = applications.requirement
  JOIN shifts ON shifts.id = requirements.shift WHERE shifts.job = ? AND applications.status = 'confirmed'
    AND NOT EXISTS (SELECT 1 FROM shift_cancellations WHERE shift = shifts.id)`;

export function canAccessRoom(account: Account, job: number) {
  const room = db().prepare("SELECT jobs.owner FROM rooms JOIN jobs ON jobs.id = rooms.job JOIN user ON user.id = jobs.owner AND user.role = 'Customer' WHERE rooms.job = ?").get(job);
  return !!room && (account.role === 'Operator' || account.id === room.owner ||
    (account.role === 'Worker' && !!db().prepare(`SELECT 1 ${confirmedWorkers} AND applications.worker = ?`).get(job, account.id)));
}

// Call within the booking transaction so alerts and staffing changes commit together.
export function notify(recipient: string, kind: NotificationKind, key: string, job: number, requirement: number | null = null) {
  db().prepare(`INSERT INTO notifications (recipient,eventKey,kind,job,requirement,createdAt)
    VALUES (?,?,?,?,?,?) ON CONFLICT(recipient,eventKey) DO NOTHING`)
    .run(recipient, key, kind, job, requirement, new Date().toISOString());
}

export function notifyRoomReady(job: number, customer: string) {
  const key = 'room-ready:' + job;
  notify(customer, 'room-ready', key, job);
  const workers = db().prepare(`SELECT DISTINCT applications.worker ${confirmedWorkers}`).all(job);
  for (const { worker } of workers) notify(String(worker), 'room-ready', key, job);
}

type Notification = {
  eventKey: string;
  id: number; kind: NotificationKind; job: number; title: string; owner: string;
  requirement: number | null; roleName: string | null; shiftName: string | null; createdAt: string; readAt: string | null;
};

const inboxQuery = `SELECT notifications.id, eventKey, kind, notifications.job, jobs.title, jobs.owner,
  notifications.requirement, requirements.name AS roleName, shifts.name AS shiftName, createdAt, readAt
  FROM notifications JOIN jobs ON jobs.id = notifications.job
  LEFT JOIN requirements ON requirements.id = notifications.requirement LEFT JOIN shifts ON shifts.id = requirements.shift
  WHERE recipient = ?`;

export function notificationsFor(account: Account) {
  return db().prepare(inboxQuery + ' ORDER BY notifications.id DESC').all(account.id) as Notification[];
}

export function unreadCount(account: Account) {
  return Number(db().prepare('SELECT COUNT(*) AS count FROM notifications WHERE recipient = ? AND readAt IS NULL').get(account.id)?.count);
}

export function markNotificationRead(account: Account, id: number) {
  return db().prepare('UPDATE notifications SET readAt = COALESCE(readAt, ?) WHERE id = ? AND recipient = ?')
    .run(new Date().toISOString(), id, account.id).changes > 0;
}

export function notificationDestination(account: Account, id: number) {
  return transaction(() => {
    const notification = db().prepare(inboxQuery + ' AND notifications.id = ?').get(account.id, id) as Notification | undefined;
    if (!notification) return;
    if (notification.kind === 'offer') {
      const application = account.role === 'Worker' && db().prepare(
        'SELECT 1 FROM applications JOIN requirements ON requirements.id = applications.requirement JOIN shifts ON shifts.id = requirements.shift WHERE applications.requirement = ? AND worker = ? AND shifts.job = ?',
      ).get(notification.requirement, account.id, notification.job);
      if (application) return '/?view=applications#assignment-' + notification.requirement;
    } else if (notification.kind === 'issue-resolved') {
      const issue = Number(notification.eventKey.split(':')[1]);
      if (db().prepare('SELECT 1 FROM job_issues WHERE id = ? AND reporter = ?').get(issue, account.id)) return '/issues#issue-' + issue;
    } else if (notification.kind === 'cancellation' && account.role === 'Worker') {
      return '/?view=applications#job-' + notification.job;
    } else if (notification.kind === 'withdrawal' || notification.kind === 'review' || notification.kind === 'cancellation') {
      if (account.role === 'Operator' || account.id === notification.owner) return '/#job-' + notification.job;
    } else if (canAccessRoom(account, notification.job)) {
      return '/rooms/' + notification.job;
    }
  }, 'read');
}

export type RoomMessage = {
  id: number; senderName: string; senderRole: Account['role']; body: string; sentAt: string;
};

function chatReadOnly(job: number) {
  return !db().prepare(`SELECT 1 FROM shifts LEFT JOIN shift_closures ON shift_closures.shift = shifts.id
    WHERE shifts.job = ? AND shift_closures.shift IS NULL
      AND NOT EXISTS (SELECT 1 FROM shift_cancellations WHERE shift = shifts.id) LIMIT 1`).get(job);
}

const pageSize = 30;
export function readMessages(account: Account, job: number, before: number | null, after: number | null) {
  return transaction(() => {
    if (!canAccessRoom(account, job)) return;
    const cursor = before ?? after;
    const where = before !== null ? ' AND id < ?' : after !== null ? ' AND id > ?' : '';
    const params = cursor === null ? [job] : [job, cursor];
    const messages = db().prepare(`SELECT id, senderName, senderRole, body, sentAt FROM room_messages
      WHERE job = ? ${where} ORDER BY id ${after === null ? 'DESC' : 'ASC'} LIMIT ${pageSize + 1}`).all(...params) as RoomMessage[];
    const more = messages.length > pageSize;
    if (more) messages.pop();
    if (after === null) messages.reverse();
    return { messages, more, readOnly: chatReadOnly(job) };
  }, 'read');
}

export function sendMessage(account: Account, job: number, input: unknown) {
  return transaction(() => {
    if (!canAccessRoom(account, job)) return { status: 404, error: 'Room unavailable.' };
    if (chatReadOnly(job)) return { status: 409, error: 'This room is read-only.' };
    const data = input && typeof input === 'object' ? input as Record<string, unknown> : {};
    const body = typeof data.body === 'string' ? data.body.trim() : '';
    const key = typeof data.key === 'string' ? data.key : '';
    if (!body || body.length > 2000 || body.includes('\0') || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)) {
      return { status: 400, error: 'Enter a message of 1 to 2,000 characters and try again.' };
    }
    const prior = db().prepare('SELECT body FROM room_messages WHERE job = ? AND sender = ? AND requestKey = ?').get(job, account.id, key);
    if (prior) return prior.body === body ? { status: 200 } : { status: 409, error: 'This send already has a different message.' };
    const profile = account.role === 'Worker' && db().prepare('SELECT display_name FROM worker_profiles WHERE worker = ?').get(account.id);
    const name = (profile && String(profile.display_name)) || account.name;
    db().prepare('INSERT INTO room_messages (job,sender,senderName,senderRole,requestKey,body,sentAt) VALUES (?,?,?,?,?,?,?)')
      .run(job, account.id, name, account.role, key, body, new Date().toISOString());
    return { status: 201 };
  });
}
