import { authOrigin } from './auth.mjs';

export function operatorContact() {
  const number = process.env.CREWLOCAL_OPERATOR_WHATSAPP?.trim();
  return number && /^[1-9]\d{7,14}$/.test(number) ? 'https://wa.me/' + number : undefined;
}

export function shareJob(title: string, area: string) {
  return 'https://wa.me/?' + new URLSearchParams({ text: title + ' · ' + area + ', Jamshedpur. Browse shifts at ' + authOrigin() });
}
