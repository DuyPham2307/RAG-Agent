import { createHmac, timingSafeEqual } from 'node:crypto';
export function signPreview(payload, actor, key, time = Date.now()) {
  if (!key || !actor) throw Error('Missing preview configuration');
  return `${time}.` + createHmac('sha256', key).update(JSON.stringify(['knowledge-preview', actor, time, payload])).digest('hex');
}
export function verifyPreview(token, payload, actor, key, now = Date.now()) {
  if (typeof token !== 'string' || !/^\d{1,15}\.[a-f0-9]{64}$/.test(token)) return false;
  const time = Number(token.split('.')[0]);
  const expected = signPreview(payload, actor, key, time);
  return time <= now && now - time < 900000 && token.length === expected.length && timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}
