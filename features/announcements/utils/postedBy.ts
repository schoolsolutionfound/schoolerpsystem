import type { Announcement } from '../types';

/** "Posted by Principal · Asha Rao", or '' when the author is unknown. */
export function postedByLabel(a: Pick<Announcement, 'postedByName' | 'postedByRole'>): string {
  const role = (a.postedByRole || '')
    .split('_')
    .filter(Boolean)
    .map((w) => (w.toLowerCase() === 'hod' ? 'HOD' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
  const who = [role, a.postedByName].filter(Boolean).join(' · ');
  return who ? `Posted by ${who}` : '';
}
