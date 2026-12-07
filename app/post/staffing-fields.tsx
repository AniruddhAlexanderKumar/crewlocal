'use client';

import { useRef, useState } from 'react';
import { estimatePaise, formatInr, parseInr } from '../../lib/money';
import { defaultRole, defaultShift, shiftLabel, type RoleInput, type ShiftInput } from '../../lib/staffing';

type DraftRole = RoleInput & { key: string };
type DraftShift = Omit<ShiftInput, 'roles'> & { key: string; roles: DraftRole[] };
const roleDraft = (key: string, name = ''): DraftRole => ({ key, name, needed: '1', pay: '', skills: '' });
function previewTime(value: string) {
  const parsed = new Date(value + ':00+05:30');
  return Number.isNaN(parsed.getTime()) ? '' : new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }).format(parsed);
}

const firstShift: DraftShift = {
  key: 'first', name: defaultShift, starts: '', ends: '', roles: [roleDraft('first', defaultRole)],
};

export function StaffingFields({ fee, initial }: { fee: number; initial?: DraftShift[] }) {
  const [expanded, setExpanded] = useState(!!initial && (initial.length > 1 || initial.some(shift => shift.roles.length > 1 || shift.name !== defaultShift || shift.roles[0].name !== defaultRole)));
  const editor = useRef<HTMLDivElement>(null);
  const [shifts, setShifts] = useState<DraftShift[]>(initial ?? [firstShift]);
  const updateShift = (key: string, update: (shift: DraftShift) => DraftShift) => {
    setShifts(current => current.map(shift => shift.key === key ? update(shift) : shift));
  };
  const simple = shifts.length === 1 && shifts[0].roles.length === 1 &&
    shifts[0].name === defaultShift && shifts[0].roles[0].name === defaultRole;

  const roles = shifts.flatMap(shift => shift.roles.map(role => ({ needed: Number(role.needed), pay: parseInr(role.pay) ?? 0 })));
  const estimate = roles.every(role => Number.isSafeInteger(role.needed) && role.needed > 0 && role.pay > 0)
    ? estimatePaise(roles, fee) : null;

  return <div className="staffing-fields">
    <input type="hidden" name="quotedFee" value={fee} />
    <button type="button" className="button secondary" aria-expanded={expanded} aria-controls="staffing-editor"
      onClick={() => {
        if (expanded && !simple) {
          const invalid = editor.current?.querySelector<HTMLInputElement>('input:invalid');
          if (invalid) {
            invalid.reportValidity();
            return;
          }
        }
        setExpanded(!expanded);
      }}>
      {expanded ? 'Hide additional staffing details' : 'Add roles or shifts'}
    </button>
    <div id="staffing-editor" ref={editor} className="staffing-fields">
      {shifts.map((shift, index) => <fieldset className="staffing-box" key={shift.key} hidden={!expanded && index > 0}>
        <legend>{shift.name.trim() || shiftLabel(index)}</legend>
        {expanded && <label>Shift name (optional)<input placeholder={shiftLabel(index)} maxLength={80} value={shift.name}
          onChange={event => updateShift(shift.key, current => ({ ...current, name: event.target.value }))} /></label>}
        <div className="form-row">
          <label>Shift start (IST)<input type="datetime-local" name={index === 0 ? 'starts' : undefined}
            required value={shift.starts} onChange={event => updateShift(shift.key, current => ({ ...current, starts: event.target.value }))} /></label>
          <label>Shift end (IST)<input type="datetime-local" name={index === 0 ? 'ends' : undefined}
            required value={shift.ends} onChange={event => updateShift(shift.key, current => ({ ...current, ends: event.target.value }))} /></label>
        </div>
        {shift.roles.map((role, roleIndex) => {
          const primary = index === 0 && roleIndex === 0;
          const updateRole = (field: keyof RoleInput, value: string) => updateShift(shift.key, current => ({
            ...current, roles: current.roles.map(item => item.key === role.key ? { ...item, [field]: value } : item),
          }));
          return <div className="staffing-fields" key={role.key} hidden={!expanded && roleIndex > 0}>
            {expanded && <label>Role name<input required maxLength={80} value={role.name}
              onChange={event => updateRole('name', event.target.value)} /></label>}
            <div className="form-row">
              <label>Workers needed<input type="number" name={primary ? 'needed' : undefined} required min={1} step={1}
                value={role.needed} onChange={event => updateRole('needed', event.target.value)} /></label>
              <label>Pay per worker (INR)<input type="number" name={primary ? 'pay' : undefined} required min="0.01" step="0.01"
                inputMode="decimal" placeholder="e.g. 600" value={role.pay} onChange={event => updateRole('pay', event.target.value)} /></label>
            </div>
            <details className="withdrawal" open={expanded || !!initial?.[index]?.roles[roleIndex]?.skills}>
              <summary>Add skill requirements</summary>
              <label>Skill requirements (optional)<input name={primary ? 'skillRequirements' : undefined} maxLength={300}
                value={role.skills} onChange={event => updateRole('skills', event.target.value)} /></label>
            </details>
            {expanded && shift.roles.length > 1 && <button type="button" className="button secondary"
              onClick={() => updateShift(shift.key, current => ({ ...current, roles: current.roles.filter(item => item.key !== role.key) }))}>
              Remove {role.name || 'role'}
            </button>}
          </div>;
        })}
        {expanded && <div className="filter-actions">
          <button type="button" className="button secondary" onClick={() => {
            const role = roleDraft(crypto.randomUUID());
            updateShift(shift.key, current => ({ ...current, roles: [...current.roles, role] }));
          }}>Add role to this shift</button>
          {shifts.length > 1 && <button type="button" className="button secondary"
            onClick={() => setShifts(current => current.filter(item => item.key !== shift.key))}>Remove this shift</button>}
        </div>}
      </fieldset>)}
      {expanded && <button type="button" className="button secondary" onClick={() => {
        const shift = { ...firstShift, key: crypto.randomUUID(), name: '', roles: [roleDraft('first')] };
        setShifts(current => [...current, shift]);
      }}>Add another shift</button>}
    </div>
    <div className="staffing-preview">
      <strong>Staffing breakdown</strong>
      <ul>{shifts.map((shift, index) => <li key={shift.key}>{shift.name.trim() || shiftLabel(index)} · {shift.roles.map(role =>
        (role.needed || '0') + ' ' + (role.name || 'unnamed role')).join(' and ')}{shift.starts && shift.ends && <small>{previewTime(shift.starts)} – {previewTime(shift.ends)} IST</small>}</li>)}</ul>
    </div>
    <div className="staffing-preview" aria-live="polite">
      <strong>Estimated cost (INR)</strong>
      <dl className="money-totals">
        <div><dt>Planned worker pay</dt><dd>{estimate ? formatInr(estimate.labour) : '—'}</dd></div>
        <div><dt>Operator fee</dt><dd>{formatInr(fee)}</dd></div>
        <div><dt>Estimated total</dt><dd>{estimate ? formatInr(estimate.total) : '—'}</dd></div>
      </dl>
    </div>
    {!simple && <input type="hidden" name="staffing" value={JSON.stringify(shifts)} />}
  </div>;
}
