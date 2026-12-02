import { parseInr } from './money';
export const defaultRole = 'Crew member';
export const defaultShift = 'Shift';
export const shiftLabel = (index: number) => index === 0 ? defaultShift : `${defaultShift} ${index + 1}`;

export type RoleInput = { name: string; needed: string; pay: string; skills: string };
export type ShiftInput = { name: string; starts: string; ends: string; roles: RoleInput[] };
type StaffingRole = { name: string; needed: number; pay: number; skills: string };
export type StaffingShift = Omit<ShiftInput, 'roles'> & { roles: StaffingRole[] };

function validTime(time: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(time)) return false;
  const utc = new Date(time + ':00Z');
  return Number.isFinite(+utc) && utc.toISOString().slice(0, 16) === time;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function field(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function parseStaffing(form: FormData): StaffingShift[] | string {
  let inputs: unknown = [{
    name: defaultShift, starts: form.get('starts'), ends: form.get('ends'),
    roles: [{ name: defaultRole, needed: form.get('needed'), pay: form.get('pay'), skills: form.get('skillRequirements') }],
  }];
  if (form.has('staffing')) {
    try {
      inputs = JSON.parse(String(form.get('staffing')));
    } catch {
      return 'Enter valid staffing details.';
    }
  }
  if (!Array.isArray(inputs) || !inputs.length) return 'Add at least one shift.';
  const shifts: StaffingShift[] = [];
  let total = 0;
  for (const [index, input] of inputs.entries()) {
    const shift = record(input);
    const name = field(shift.name) || shiftLabel(index);
    const starts = field(shift.starts);
    const ends = field(shift.ends);
    if (name.length > 80) return 'Keep shift names within 80 characters.';
    if (!validTime(starts) || !validTime(ends) || starts >= ends) return 'Enter an end time after the start for every shift.';
    if (!Array.isArray(shift.roles) || !shift.roles.length) return 'Add at least one role to every shift.';
    const roles: StaffingRole[] = [];
    for (const value of shift.roles) {
      const role = record(value);
      const roleName = field(role.name);
      const needed = Number(field(role.needed));
      const pay = parseInr(field(role.pay));
      const skills = field(role.skills);
      if (!roleName || roleName.length > 80) return 'Enter a role name of up to 80 characters.';
      if (roles.some(existing => existing.name.toLowerCase() === roleName.toLowerCase())) return 'Use distinct role names within each shift.';
      if (!Number.isSafeInteger(needed) || needed <= 0) return 'Enter a positive whole headcount for every role.';
      if (pay === null || pay <= 0) return 'Enter positive INR pay with up to two decimal places for every role.';
      if (skills.length > 300) return 'Keep skill requirements within 300 characters per role.';
      total += needed;
      if (!Number.isSafeInteger(total)) return 'The total headcount is too large.';
      roles.push({ name: roleName, needed, pay, skills });
    }
    shifts.push({ name, starts, ends, roles });
  }
  return shifts;
}
