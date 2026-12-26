import { describe, it, expect } from 'vitest';
import { mapFeeData, mapParentFees } from '../../features/accountant/utils/feeMappers';
import { incomeCsvRows } from '../../features/accountant/utils/incomeCsv';

const fees = [
  {
    id: 'fs_1',
    title: 'Term 1 Tuition',
    category: 'student_fee',
    amount: '15000',
    dueDate: '2026-10-15',
    status: 'active',
    classSectionId: null,
  },
  {
    id: 'fs_2',
    title: 'Archived Fee',
    category: 'student_fee',
    amount: '100',
    status: 'archived',
  },
];

const students = [
  {
    id: 'stu_1',
    fullName: 'Asha Rao',
    rollNoOrUSN: 'USN01',
    scope: JSON.stringify({ classSectionName: '10-A', section: 'A' }),
    parentPhone: '9999999999',
  },
  {
    id: 'stu_2',
    fullName: 'Ben Park',
    rollNoOrUSN: 'USN02',
    scope: '{}',
  },
];

const payments = [
  {
    id: 'fp_1',
    feeStructureId: 'fs_1',
    studentId: 'stu_1',
    amount: '15000',
    paymentMethod: 'upi',
    paymentDate: '2026-09-20',
    status: 'paid',
    receiptNo: 'REC-1001',
    notes: null,
  },
];

describe('mapFeeData', () => {
  it('uses the student name and roll number carried by the receipt', () => {
    const [record] = mapFeeData(fees as any, [{ ...payments[0], studentName: 'Asha Rao', rollNo: 'USN01' }] as any);
    expect(record.payerName).toBe('Asha Rao');
    expect(record.rollNo).toBe('USN01');
  });

  it('leaves out cancelled and refunded receipts', () => {
    const rows = ['cancelled', 'refunded'].map((status, i) => ({ ...payments[0], id: `x${i}`, status }));
    expect(mapFeeData(fees as any, rows as any, students as any)).toEqual([]);
  });

  it('maps payments to paid IncomeRecords with joined student/fee data', () => {
    const records = mapFeeData(fees as any, payments as any, students as any);
    const paid = records.find((r) => r.id === 'fp_1');
    expect(paid).toBeDefined();
    expect(paid!.status).toBe('paid');
    expect(paid!.title).toBe('Term 1 Tuition');
    expect(paid!.payerName).toBe('Asha Rao');
    expect(paid!.amount).toBe(15000);
    expect(paid!.receiptNo).toBe('REC-1001');
    expect(paid!.paymentMethod).toBe('upi');
    expect(paid!.feeStructureId).toBe('fs_1');
    expect(paid!.paymentId).toBe('fp_1');
    expect(paid!.classSection).toBe('10-A');
  });

  it('does not synthesize pending dues without an authoritative student ledger', () => {
    const records = mapFeeData(fees as any, payments as any, students as any);
    const pendingForStu2 = records.filter((r) => r.studentId === 'stu_2' && r.status === 'pending');
    expect(pendingForStu2).toEqual([]);
  });

  it('skips archived fee structures for pending dues', () => {
    const records = mapFeeData(fees as any, [], students as any);
    expect(records.some((r) => r.feeStructureId === 'fs_2')).toBe(false);
  });

  it('returns only payment-based records when student list is empty', () => {
    const records = mapFeeData(fees as any, payments as any, []);
    // student missing → payerName falls back to studentId
    expect(records).toHaveLength(1);
    expect(records[0].payerName).toBe('stu_1');
  });

  it('handles empty inputs', () => {
    expect(mapFeeData([], [], [])).toEqual([]);
  });

  it('normalizes invalid category/method/status', () => {
    const records = mapFeeData(
      [{ id: 'f', title: 'X', category: 'weird', amount: '10', status: 'active' }] as any,
      [
        {
          id: 'p',
          feeStructureId: 'f',
          studentId: 's',
          amount: '10',
          paymentMethod: 'bitcoin',
          status: 'zzz',
        },
      ] as any,
      []
    );
    // An unknown fee type must not be counted as school fees.
    expect(records[0].category).toBe('other_fee');
    expect(records[0].paymentMethod).toBe('unknown');
    expect(records[0].status).toBe('pending');
  });
});

describe('receipts that pay several kinds of fee', () => {
  const [record] = mapFeeData(
    [],
    [
      {
        id: 'p1',
        feeStructureId: '',
        studentId: 's1',
        studentName: 'Asha',
        amount: '1000',
        paymentDate: '2026-12-10',
        paymentMethod: 'cash',
        status: 'paid',
        receiptNo: 'REC-1',
        allocations: [
          { title: 'Term 1', category: 'student_fee', amount: '600' },
          { title: 'Shirt', category: 'uniform_fee', amount: '300' },
        ],
      },
    ],
    []
  );

  it('splits the amount by type and keeps money paid in advance', () => {
    expect(record.parts).toEqual([
      { category: 'student_fee', title: 'Term 1', amount: 600 },
      { category: 'uniform_fee', title: 'Shirt', amount: 300 },
      { category: 'fee_advance', title: 'Paid in advance', amount: 100 },
    ]);
  });

  it('exports one CSV line per type, adding up to the receipt', () => {
    const [header, ...lines] = incomeCsvRows([record]);
    const amount = header.indexOf('Amount (INR)');
    const type = header.indexOf('Type');
    expect(lines.map((l) => [l[type], l[amount]])).toEqual([
      ['School fees', 600],
      ['Uniform', 300],
      ['Paid in advance', 100],
    ]);
  });
});

describe('mapParentFees', () => {
  it('maps parent statement rows to IncomeRecords', () => {
    const rows = [
      {
        id: 'fs_1',
        title: 'Term 1',
        category: 'student_fee',
        amount: 5000,
        status: 'paid',
        studentId: 's1',
        studentName: 'Kid',
        rollNo: 'R1',
        paymentId: 'fp_9',
        paymentDate: '2026-09-01',
        receiptNo: 'REC-9',
        paymentMethod: 'cash',
        dueDate: '2026-09-15',
        notes: null,
      },
    ];
    const out = mapParentFees(rows);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('fp_9');
    expect(out[0].status).toBe('paid');
    expect(out[0].amount).toBe(5000);
    expect(out[0].receiptNo).toBe('REC-9');
    expect(out[0].paymentMethod).toBe('cash');
  });

  it('uses structure id when no payment yet', () => {
    const out = mapParentFees([
      { id: 'fs_2', title: 'Bus', amount: '2000', status: 'pending', category: 'bus_fee' },
    ]);
    expect(out[0].id).toBe('fs_2');
    expect(out[0].status).toBe('pending');
    expect(out[0].amount).toBe(2000);
    expect(out[0].category).toBe('bus_fee');
  });

  it('handles empty array', () => {
    expect(mapParentFees([])).toEqual([]);
    expect(mapParentFees(undefined as any)).toEqual([]);
  });
});
