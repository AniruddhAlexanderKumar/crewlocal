
import { getLanguage, getTranslator } from "../lib/language-server";
import { attendanceLabels, formatAttendanceTime, type Attendance } from '../lib/attendance';
import type { Requirement } from '../lib/db';

export async function AttendanceRecord({ record }: { record: Attendance }) {
  const t = await getTranslator();
  const language = await getLanguage();
  return <div className="attendance-record">
    <strong>{t(attendanceLabels[record.status])}</strong>
    {record.checkedIn && <span>{t("Check-in")} {formatAttendanceTime(record.checkedIn, language)}</span>}
    {record.checkedOut && <span>{t("Checkout")} {formatAttendanceTime(record.checkedOut, language)}</span>}
    {record.noShowAt && <span>{t("No-show recorded")} {formatAttendanceTime(record.noShowAt, language)}</span>}
  </div>;
}

export async function AttendanceTotals({ role }: { role: Requirement }) {
  const t = await getTranslator();
  return <dl className="attendance-totals" aria-label={t("Attendance totals")}>
    {[
      ['Planned', role.needed], ['Confirmed', role.confirmed], ['Attended', role.attended],
      ['No-shows', role.noShows], ['Unfilled', Math.max(role.needed - role.confirmed, 0)],
    ].map(([label, value]) => <div key={label}><dt>{t(String(label))}</dt><dd>{value}</dd></div>)}
  </dl>;
}
