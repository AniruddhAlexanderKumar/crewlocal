import { phoneEnabled } from '../lib/phone-auth.mjs';
import { Brand } from './brand';
import { getLanguage, getTranslator } from '../lib/language-server';
import { formatInr } from '../lib/money';
import { unreadCount } from '../lib/coordination';
import { NotificationLink } from './notification-link';
import Link from 'next/link';
import { CrewLink } from './crew-transition';
import { LanguagePicker } from './language-picker';
import {
  BriefcaseBusiness, CalendarDays, LockKeyhole,
  MapPin, Plus, Wallet, PanelsTopLeft, UserRound, ClipboardList, ListChecks,
} from 'lucide-react';
import { crewReady, jobInactive, jobCompleted, jobNeedsReplacement, shiftIsUpcoming, slotsAvailable, staffingOpen, type Account, type Job, type Shift, type Requirement } from '../lib/db';

export { Brand };

export async function Shell({ account, current, children }: { account: Account; current: string; children: React.ReactNode }) {
  const t = await getTranslator();
  const worker = account.role === 'Worker';
  const unread = unreadCount(account);
  return <div className="shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label={t("Workspace")}>
        <div className="workspace-nav-group">
          <p className="nav-label">{t("Workspace")}</p>
          {account.role === 'Operator' && <Link href="/pilot" aria-current={current === 'pilot' ? 'page' : undefined}><ListChecks size={18} />{t('Pilot desk')}</Link>}
          <Link href="/" aria-current={current === 'jobs' ? 'page' : undefined}><BriefcaseBusiness size={18} />{t(worker ? 'Browse jobs' : account.role === 'Operator' ? 'Staffing desk' : 'My jobs')}</Link>
          {worker && <Link href="/?view=applications" aria-current={current === 'applications' ? 'page' : undefined}><PanelsTopLeft size={18} />{t('My applications')}</Link>}
          {account.role === 'Customer' && <CrewLink href="/post" aria-current={current === 'post' ? 'page' : undefined}><Plus size={18} />{t('Post a job')}</CrewLink>}
          <Link href="/?view=rooms" aria-current={current === 'rooms' ? 'page' : undefined}><LockKeyhole size={18} />{t('Job rooms')}</Link>
        </div>
        <div className="workspace-nav-group">
          <p className="nav-label">{t("Account and support")}</p>
          <NotificationLink key={unread} label={t("Notifications")} initialUnread={unread} selected={current === 'notifications'} />
          {account.role !== 'Operator' && phoneEnabled() && <Link href="/phone">{t("Phone sign-in")}</Link>}
          {worker && <Link href="/profile" aria-current={current === 'profile' ? 'page' : undefined}><UserRound size={18} />{t('My profile')}</Link>}
          {account.role !== 'Operator' && <Link href="/issues" aria-current={current === 'issues' ? 'page' : undefined}><ClipboardList size={18} />{t('My issues')}</Link>}
        </div>
      </nav>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="location"><MapPin size={16} /> {t("Jamshedpur, Jharkhand")}</div>
        <div className="account-menu">
          <span><strong>{account.name}</strong><small>{t(account.role)}</small></span>
          <LanguagePicker language={await getLanguage() ?? "en"} compact />
          <form method="post" action="/api/account" data-crew-transition>
            <button className="button secondary" name="action" value="sign-out">{t('Sign out')}</button>
          </form>
        </div>
      </header>
      <main>{children}</main>
      <footer><span>The Crew People</span><span>{t("Jamshedpur staffing")}</span></footer>
    </div>
  </div>;
}

export function Action({ name, job, requirement, worker, children, variant = 'primary' }: {
  name: string; job: number; requirement: number; worker?: string; children: React.ReactNode; variant?: 'primary' | 'secondary';
}) {
  return <form method="post" action="/api/action">
    <input type="hidden" name="action" value={name} />
    <input type="hidden" name="job" value={job} />
    <input type="hidden" name="requirement" value={requirement} />
    {worker && <input type="hidden" name="worker" value={worker} />}
    <button className={'button ' + variant}>{children}</button>
  </form>;
}

const dateFormats = (locale: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const timeFormats = (locale: string) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export async function ShiftTime({ shift }: { shift: Shift }) {
  const locale = (await getLanguage() ?? 'en') + '-IN';
  const dateFormat = dateFormats(locale);
  const timeFormat = timeFormats(locale);
  const start = new Date(shift.starts + ':00+05:30');
  const end = new Date(shift.ends + ':00+05:30');
  return <span className="shift-time"><CalendarDays size={16} /> <span>{dateFormat.format(start)} · {timeFormat.format(start)} – {shift.starts.slice(0, 10) !== shift.ends.slice(0, 10) && dateFormat.format(end) + ', '}{timeFormat.format(end)} IST</span></span>;
}

export async function RoleFacts({ role }: { role: Requirement }) {
  const t = await getTranslator();
  return <div className="role-facts">
    <span><Wallet size={16} /> <strong>{formatInr(role.pay)}</strong> {t("/ worker")}</span>
    {role.skills && <p className="skill-requirements"><strong>{t("Skills needed")}</strong> {role.skills}</p>}
  </div>;
}

export async function JobArea({ job }: { job: Job }) {
  const t = await getTranslator();
  return <p className="job-area"><MapPin size={16} />{job.area}{t(", Jamshedpur")}</p>;
}

export async function JobCard({ job, children }: { job: Job; children?: React.ReactNode }) {
  const t = await getTranslator();
  const ready = crewReady(job);
  const hasAvailableSlot = job.shifts.some(shift => shiftIsUpcoming(shift) &&
    shift.roles.some(role => slotsAvailable(role) > 0));
  const reviewLabels = { pending: 'Awaiting review', changes: 'Changes requested', declined: 'Declined', approved: '' };
  const status = jobInactive(job) && !jobCompleted(job) ? 'Cancelled' : reviewLabels[job.reviewStatus] || (ready ? 'Crew ready' : jobNeedsReplacement(job) ? 'Replacement needed' :
    !staffingOpen(job) ? 'Staffing ended' : hasAvailableSlot ? 'Staffing open' : 'Slots currently held');
  return <article className="card" id={'job-' + job.id}>
    <div className="card-top"><span className={'job-icon tone-' + (job.id % 3)}><BriefcaseBusiness size={22} /></span><span className={'badge ' + (ready ? 'ready' : 'open')}><i />{t(status)}</span></div>
    {jobCompleted(job) && <span className="badge ready completion-badge">{t("Completed")}</span>}
    <p className="job-category">{t(job.category)}</p>
    <h3>{job.title}</h3>
    <p className="description">{job.description}</p>
    <JobArea job={job} />
    <div className="progress"><div><span>{t("Crew progress")}</span><strong>{job.confirmed} {t("of")} {job.needed} {t("confirmed")}</strong></div><progress max={job.needed} value={job.confirmed} aria-label={t("Crew confirmations")} /></div>
    {children && <div className="card-actions">{children}</div>}
  </article>;
}
export async function RoomLink({ job }: { job: Job }) {
  const t = await getTranslator();
  return <Link href={'/rooms/' + job.id} className="button secondary"><LockKeyhole size={15} />{t("Open job room")}</Link>;
}
