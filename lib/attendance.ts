export type AttendanceStatus = 'pending' | 'checked_in' | 'checked_out' | 'no_show';
export type Attendance = {
  status: AttendanceStatus;
  checkedIn: string | null;
  checkedOut: string | null;
  noShowAt: string | null;
};
export type AttendanceEvent = Attendance & {
  id: number; requirement: number; worker: string; previous: string;
  reason: string | null; operator: string; recordedAt: string;
};

export const pendingAttendance: Attendance = { status: 'pending', checkedIn: null, checkedOut: null, noShowAt: null };
export const attendanceLabels: Record<AttendanceStatus, string> = {
  pending: 'Awaiting attendance', checked_in: 'Checked in', checked_out: 'Checked out', no_show: 'No-show',
};
export const attendanceActions = ['check-in', 'check-out', 'no-show', 'correct', 'close-shift'] as const;
export const isAttendanceAction = (value: unknown) => attendanceActions.some(action => value === action);
export const shiftInstant = (value: string) => Date.parse(value + ':00+05:30');

export function parseIstAttendance(value: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?$/.test(value)) return null;
  const date = new Date(value + '+05:30');
  if (!Number.isFinite(+date)) return null;
  return new Date(+date + 330 * 60_000).toISOString().startsWith(value) ? date.toISOString() : null;
}

export function istInputValue(value: string | null) {
  return value ? new Date(Date.parse(value) + 330 * 60_000).toISOString().slice(0, 23) : '';
}

const istFormats = Object.fromEntries(['en', 'hi'].map(language => [
  language, new Intl.DateTimeFormat(language + '-IN', {
    dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Kolkata',
  }),
]));
export function formatAttendanceTime(value: string, language: 'en' | 'hi' = 'en') {
  return istFormats[language].format(new Date(value)) + ' IST';
}
