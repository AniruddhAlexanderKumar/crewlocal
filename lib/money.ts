const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

export function formatInr(paise: number) {
  const exact = BigInt(paise);
  const whole = exact / 100n;
  const fraction = String((exact < 0n ? -exact : exact) % 100n).padStart(2, '0');
  return inr.formatToParts(exact < 0n && whole === 0n ? -0 : whole)
    .map(part => part.type === 'fraction' ? fraction : part.value).join('');
}

export function parseInr(value: string, signed = false): number | null {
  if (!(signed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/).test(value)) return null;
  const [rupees, fraction = ''] = value.replace(/^-/, '').split('.');
  const magnitude = BigInt(rupees) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (magnitude > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(value.startsWith('-') ? -magnitude : magnitude);
}

export function estimatePaise(roles: { needed: number; pay: number }[], fee: number) {
  const labour = roles.reduce((sum, role) => sum + role.needed * role.pay, 0);
  const total = labour + fee;
  return Number.isSafeInteger(total) && total >= 0 ? { labour, fee, total } : null;
}
