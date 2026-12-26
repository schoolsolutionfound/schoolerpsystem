/** Times as people write them ("09:30 AM"), kept as text because old events already are. */
export interface Time {
  hour: number;
  minute: number;
  half: 'AM' | 'PM';
}

export function parseTime(text: string): Time | null {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(text.trim());
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) > 59) return null;
  return { hour: Number(m[1]), minute: Number(m[2]), half: m[3].toUpperCase() as Time['half'] };
}

export const formatTime = (t: Time): string => `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')} ${t.half}`;

/** "14:05" (how periods are saved) to "02:05 PM", and back. */
export function from24h(text: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return '';
  const h = Number(m[1]);
  return formatTime({ hour: h % 12 || 12, minute: Number(m[2]), half: h < 12 ? 'AM' : 'PM' });
}

export function to24h(text: string): string {
  const t = parseTime(text);
  if (!t) return '';
  const total = minutesOfDay(t);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export const minutesOfDay = (t: Time): number => (t.hour % 12) * 60 + t.minute + (t.half === 'PM' ? 720 : 0);

/** "09:30 AM - 04:30 PM" as two times; other text comes back as `other`. */
export function splitRange(text: string): { start: string; end: string; other: string } {
  const parts = text.split(/\s*[-–]\s*/).map(parseTime);
  if (!text.trim() || parts.length > 2 || parts.some((p) => !p)) return { start: '', end: '', other: text.trim() };
  return { start: formatTime(parts[0]!), end: parts[1] ? formatTime(parts[1]) : '', other: '' };
}
