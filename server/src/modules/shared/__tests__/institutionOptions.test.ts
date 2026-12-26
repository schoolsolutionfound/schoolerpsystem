import { describe, expect, it } from 'vitest';
import { nameProblem, OptionPatchSchema, OptionSchema } from '../institutionOptions.js';
import { CreateIncomeSchema } from '../../accounts/accounts.schema.js';
import { CreateExpenseSchema } from '../../admin/admin.schema.js';

describe('lists a school fills in itself', () => {
  const list = [
    { key: 'opt_1', label: 'Main Hall', active: true },
    { key: 'opt_2', label: 'Old Lab', active: false },
  ];

  it('refuses a name already used, whatever the capitals or spacing', () => {
    expect(nameProblem('venue', list, ' main   HALL ')).toContain('already have a venue');
    expect(nameProblem('venue', list, 'old lab')).toContain('hidden');
    expect(nameProblem('venue', list, 'Main Hall', 'opt_1')).toBe('');
    expect(nameProblem('venue', list, 'Library')).toBe('');
  });

  it('refuses the names of the expense types that come with the app', () => {
    expect(nameProblem('expense_category', [], 'salaries')).toContain('Salaries');
    expect(nameProblem('income_category', [], 'rent')).toContain('Rent');
    expect(nameProblem('venue', [], 'Hostel')).toBe('');
  });

  it('tidies names and needs something to change', () => {
    expect(OptionSchema.parse({ label: ' Sports   ground ' })).toEqual({ label: 'Sports ground' });
    expect(OptionSchema.safeParse({ label: '  ' }).success).toBe(false);
    expect(OptionPatchSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a school’s own category on income, but not any text', () => {
    const income = { title: 'Stall', payerName: 'Shop', amount: 100, paymentDate: '2026-12-20' };
    expect(CreateIncomeSchema.parse({ ...income, category: 'opt_0123456789ab' }).category).toBe('opt_0123456789ab');
    expect(CreateIncomeSchema.safeParse({ ...income, category: 'student_fee' }).success).toBe(false);
  });

  it('accepts a school’s own category on an expense, but not any text', () => {
    const bill = { title: 'Mats', payeeName: 'Shop', amount: 100 };
    expect(CreateExpenseSchema.parse({ ...bill, category: 'opt_0123456789ab' }).category).toBe('opt_0123456789ab');
    expect(CreateExpenseSchema.safeParse({ ...bill, category: 'anything' }).success).toBe(false);
  });
});
