'use client';

import { useLanguage, useTranslator } from "../client-language";

import { useState } from 'react';
import { estimatePaise, formatInr, parseInr } from '../../lib/money';
import { defaultRole, defaultShift, shiftLabel, type RoleInput, type ShiftInput } from '../../lib/staffing';

type DraftRole = RoleInput & { key: string };
type DraftShift = Omit<ShiftInput, 'roles'> & { key: string; roles: DraftRole[] };
const roleDraft = (key: string, name = ''): DraftRole => ({ key, name, needed: '1', pay: '', skills: '' });
function previewTime(value: string, locale: string) {
  const parsed = new Date(value + ':00+05:30');
  return Number.isNaN(parsed.getTime()) ? '' : new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }).format(parsed);
}

const firstShift: DraftShift = {
  key: 'first', name: defaultShift, starts: '', ends: '', roles: [roleDraft('first', defaultRole)],
};

export function StaffingFields({ fee, initial, shiftAndPayLabel }: { fee: number; initial?: DraftShift[]; shiftAndPayLabel: string }) {
  const t = useTranslator();
  const locale = useLanguage() + '-IN';
  const [expanded, setExpanded] = useState(!!initial && (initial.length > 1 || initial.some(shift => shift.roles.length > 1 || shift.name !== defaultShift || shift.roles[0].name !== defaultRole)));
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
    <div id="staffing-editor" className="staffing-fields">
      {shifts.map((shift, index) => <fieldset className={expanded ? "staffing-box" : "post-section post-section-fields"} key={shift.key}>
        <legend>{expanded ? shift.name.trim() || shiftLabel(index) : shiftAndPayLabel}</legend>
        {expanded && <label>{t("Shift name (optional)")}<input placeholder={shiftLabel(index)} maxLength={80} value={shift.name}
          onChange={event => updateShift(shift.key, current => ({ ...current, name: event.target.value }))} /></label>}
        <div className="form-row">
          <label>{t("Shift start (IST)")}<input type="datetime-local" name={index === 0 ? 'starts' : undefined}
            required value={shift.starts} onChange={event => updateShift(shift.key, current => ({ ...current, starts: event.target.value }))} /></label>
          <label>{t("Shift end (IST)")}<input type="datetime-local" name={index === 0 ? 'ends' : undefined}
            required value={shift.ends} onChange={event => updateShift(shift.key, current => ({ ...current, ends: event.target.value }))} /></label>
        </div>
        {shift.roles.map((role, roleIndex) => {
          const primary = index === 0 && roleIndex === 0;
          const updateRole = (field: keyof RoleInput, value: string) => updateShift(shift.key, current => ({
            ...current, roles: current.roles.map(item => item.key === role.key ? { ...item, [field]: value } : item),
          }));
          return <div className="staffing-fields" key={role.key}>
            {expanded && <label>{t("Role name")}<input required maxLength={80} value={role.name}
              onChange={event => updateRole('name', event.target.value)} /></label>}
            <div className="form-row">
              <label>{t("Workers needed")}<input type="number" name={primary ? 'needed' : undefined} required min={1} step={1}
                value={role.needed} onChange={event => updateRole('needed', event.target.value)} /></label>
              <label>{t("Pay per worker (INR)")}<input type="number" name={primary ? 'pay' : undefined} required min="0.01" step="0.01"
                inputMode="decimal" placeholder={t("e.g. 600")} value={role.pay} onChange={event => updateRole('pay', event.target.value)} /></label>
            </div>
            <details className="post-options" open={!!initial?.[index]?.roles[roleIndex]?.skills}>
              <summary>{t("Skills (optional)")}</summary>
              <label>{t("Skill requirements")}<input name={primary ? 'skillRequirements' : undefined} maxLength={300}
                value={role.skills} onChange={event => updateRole('skills', event.target.value)} /></label>
            </details>
            {expanded && shift.roles.length > 1 && <button type="button" className="button secondary"
              onClick={() => updateShift(shift.key, current => ({ ...current, roles: current.roles.filter(item => item.key !== role.key) }))}>{t("Remove")} {role.name || t("role")}
            </button>}
          </div>;
        })}
        {expanded && <div className="filter-actions">
          <button type="button" className="button secondary" onClick={() => {
            const role = roleDraft(crypto.randomUUID());
            updateShift(shift.key, current => ({ ...current, roles: [...current.roles, role] }));
          }}>{t("Add role to this shift")}</button>
          {shifts.length > 1 && <button type="button" className="button secondary"
            onClick={() => setShifts(current => current.filter(item => item.key !== shift.key))}>{t("Remove this shift")}</button>}
        </div>}
      </fieldset>)}
      {expanded && <button type="button" className="button secondary" onClick={() => {
        const shift = { ...firstShift, key: crypto.randomUUID(), name: '', roles: [roleDraft('first')] };
        setShifts(current => [...current, shift]);
      }}>{t("Add another shift")}</button>}
    </div>
    {(simple || !expanded) && <button type="button" className="button secondary"
      aria-expanded={expanded} aria-controls="staffing-editor" onClick={() => setExpanded(!expanded)}>
      {expanded ? t("Use simple form") : t("Add roles or shifts")}
    </button>}
    <div className="staffing-preview">
      {estimate ? <>
        <div className="post-estimate"><strong>{t("Estimated total")}</strong><strong>{formatInr(estimate.total)}</strong></div>
        {fee > 0 && <p>{formatInr(estimate.labour)} {t("worker pay +")} {formatInr(fee)} {t("operator fee")}</p>}
      </> : <p>{t("Enter headcount and pay to see the estimated total.")}</p>}
      {!simple && <details className="post-options">
        <summary>{t("Staffing breakdown")}</summary>
        <ul>{shifts.map((shift, index) => <li key={shift.key}>{shift.name.trim() || shiftLabel(index)} · {shift.roles.map(role =>
          (role.needed || '0') + ' ' + (role.name || t('unnamed role'))).join(' ' + t('and') + ' ')}{shift.starts && shift.ends && <small>{previewTime(shift.starts, locale)} – {previewTime(shift.ends, locale)} IST</small>}</li>)}</ul>
      </details>}
    </div>
    {!simple && <input type="hidden" name="staffing" value={JSON.stringify(shifts)} />}
  </div>;
}
