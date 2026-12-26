import { describe, it, expect } from 'vitest';
import { afternoonStart, sessionByPeriod } from '../attendanceSessions.js';

const p = (id: string, startTime: string, endTime: string, label = id) => ({ id, label, startTime, endTime });

describe('morning and afternoon sessions', () => {
  it('splits on the lunch gap, not on short breaks', () => {
    const s = sessionByPeriod([
      p('1', '09:00', '09:50'), p('2', '10:00', '10:50'), p('3', '11:00', '11:50'),
      p('4', '12:00', '12:50'), p('5', '13:30', '14:20'), p('6', '14:30', '15:20'),
    ]);
    expect([...s.entries()]).toEqual([
      ['1', 'morning'], ['2', 'morning'], ['3', 'morning'], ['4', 'morning'], ['5', 'afternoon'], ['6', 'afternoon'],
    ]);
  });

  it('uses a period named lunch when there is one', () => {
    expect(afternoonStart([p('1', '11:00', '11:45'), p('L', '11:45', '12:15', 'Lunch Break'), p('2', '12:15', '13:00')])).toBe(705);
  });

  it('falls back to 12:30 without a lunch break', () => {
    const s = sessionByPeriod([p('1', '11:40', '12:20'), p('2', '12:30', '13:10')]);
    expect(s.get('1')).toBe('morning');
    expect(s.get('2')).toBe('afternoon');
  });

  it('leaves out periods without a time', () => {
    expect(sessionByPeriod([{ id: 'x', label: 'X', startTime: '', endTime: '' }]).size).toBe(0);
  });
});
