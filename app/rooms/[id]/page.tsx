import { getLanguage } from '../../../lib/language-server';
import { translate } from '../../../lib/languages';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LockKeyhole, UsersRound } from 'lucide-react';
import { crewReady, getRoom, jobCompleted, jobInactive, jobNeedsReplacement, roleNeedsReplacement, shiftIsUpcoming, staffingOpen } from '../../../lib/db';
import { activeAccount } from '../../../lib/session';
import { RoomChat } from '../../room-chat';
import { AttendanceTotals } from '../../attendance-ui';
import { JobArea, Shell, ShiftTime } from '../../ui';

export default async function Room({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const id = Number((await params).id);
  const room = account && Number.isSafeInteger(id) && getRoom(account, id);
  if (!account || !room) notFound();
  const language = await getLanguage() ?? "en";
  const t = (label: string) => translate(language, label);
  const ready = crewReady(room.job);
  return <Shell account={account} current="rooms">
    <div className="form-heading"><Link href="/?view=rooms" className="back-link">{t('Job rooms')}</Link>
      <p className="room-label"><LockKeyhole size={16} /> {t('Private job room')}</p>
      <h1>{room.job.title}</h1><span className={ready ? 'badge ready' : 'badge open'}><i />{t(ready ? 'Crew ready' : jobNeedsReplacement(room.job) ? 'Replacement needed' : staffingOpen(room.job) ? 'Onboarding crew' : 'Staffing ended')}</span>
      {jobCompleted(room.job) && <span className="badge ready completion-badge">{t("Completed")}</span>}
    </div>
    <section className="room-panel"><h2>{t('Shift details')}</h2><JobArea job={room.job} /><p>{t('Requested by')} <bdi>{room.requester}</bdi></p><p>{room.job.description}</p></section>
    {account.role === 'Operator' && <Link className="button secondary" href={'/attendance/' + id}>{t("Manage attendance")}</Link>}
    <section className="room-panel"><h2>{t('Reporting instructions')}</h2>{room.address && <p className="reporting"><strong>{t("Exact address")}</strong><br />{room.address}</p>}<p className="reporting">{room.instructions || t("The operator hasn’t added reporting instructions yet.")}</p></section>
    <section className="room-panel"><h2><UsersRound size={21} /> {t('Crew roster')} <span className="roster-count">{room.crew.length}</span></h2>
      {room.job.shifts.map(shift => <section className="shift-group" key={shift.id}>
        <h3>{shift.name}</h3><ShiftTime shift={shift} />
        {shift.cancelledAt && <span className="badge open">{t("Shift cancelled")}</span>}
        {shift.closedAt && <span className="badge ready">{t("Shift closed")}</span>}
        {shift.roles.map(role => <div className="role-group" key={role.id}>
          <h4>{role.name}</h4>
          <p className="availability">{role.confirmed} {t("of")} {role.needed} {t("confirmed")}</p>
          {account.role === 'Customer' && !shift.cancelledAt && !shiftIsUpcoming(shift) && <AttendanceTotals role={role} />}
          {shiftIsUpcoming(shift) && roleNeedsReplacement(role) && <span className="badge open">{t("Replacement needed")}</span>}
          <ul className="roster">{room.crew.filter(member => member.requirement === role.id).map(({ id, name }) =>
            <li key={id}><span className="avatar">{name.split(' ').map(part => part[0]).join('')}</span>{name}<span className="badge ready">{t('Confirmed')}</span></li>)}</ul>
        </div>)}
      </section>)}
    </section>
    <RoomChat language={language} key={id} job={id} completed={jobInactive(room.job)} />
  </Shell>;
}
