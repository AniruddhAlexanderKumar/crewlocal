import { createHash, timingSafeEqual } from 'node:crypto';

export const pilotMode = () => process.env.CREWLOCAL_PILOT_MODE === '1';

export function acceptsPilotInvite(code: string) {
  if (!pilotMode()) return true;
  const configured = process.env.CREWLOCAL_PILOT_INVITE_CODE?.trim();
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return !!configured && code.length <= 256 && timingSafeEqual(digest(code.trim()), digest(configured));
}
