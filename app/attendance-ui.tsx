import { attendanceLabels, formatAttendanceTime, type Attendance } from '../lib/attendance';
import type { Requirement } from '../lib/db';

export function AttendanceRecord({ record }: { record: Attendance }) {
  return <div className="attendance-record">
    <strong>{attendanceLabels[record.status]}</strong>
    {record.checkedIn && <span>Check-in {formatAttendanceTime(record.checkedIn)}</span>}
    {record.checkedOut && <span>Checkout {formatAttendanceTime(record.checkedOut)}</span>}
    {record.noShowAt && <span>No-show recorded {formatAttendanceTime(record.noShowAt)}</span>}
  </div>;
}

export function AttendanceTotals({ role }: { role: Requirement }) {
  return <dl className="attendance-totals" aria-label="Attendance totals">
    {[
      ['Planned', role.needed], ['Confirmed', role.confirmed], ['Attended', role.attended],
      ['No-shows', role.noShows], ['Unfilled', Math.max(role.needed - role.confirmed, 0)],
    ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}
