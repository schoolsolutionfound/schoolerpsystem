/**
 * YYYY-MM-DD for a Date in the device's local timezone.
 *
 * `date.toISOString().slice(0, 10)` gives the UTC day instead, which is a day
 * behind in India between midnight and 05:30 (and a day ahead in the evening
 * for schools west of UTC). Use this for "today" and for dates built from
 * local calendar arithmetic.
 */
export function toLocalYMD(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
