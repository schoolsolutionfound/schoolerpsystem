import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({ type: 'school', course: undefined as any, saved: [] as any[] }));

vi.mock('../../shared/db/index.js', () => {
  const save = (data: any) => {
    state.saved.push(data);
    return { returning: async () => [data] };
  };
  return {
    withTransaction: vi.fn(),
    db: {
      query: {
        institutions: { findFirst: async () => ({ institutionType: state.type }) },
        admissionCourses: { findFirst: async () => state.course },
        admissionFormConfigs: { findFirst: async () => undefined },
      },
      insert: () => ({ values: save }),
      update: () => ({ set: (data: any) => ({ where: () => save(data) }) }),
    },
  };
});

import { admissionService } from '../admission.service.js';
import { CreateApplicationSchema, CreateCourseSchema } from '../admission.schema.js';

const course = (programType?: string) =>
  CreateCourseSchema.parse({ academicYear: '2026-27', courseCode: 'C6', courseName: 'Class 6', totalSeats: 10, programType });
const application = (programType?: string) =>
  CreateApplicationSchema.parse({ academicYear: '2026-27', fullName: 'Asha', parentPhone: '9999999999', programType });
const rejected = { statusCode: 400, code: 'INVALID_PROGRAM_TYPE' };

beforeEach(() => {
  state.type = 'school';
  state.course = undefined;
  state.saved = [];
});

describe('admission program types follow the institution type', () => {
  it.each(['engineering', 'degree'])('refuses %s in a school', async (programType) => {
    await expect(admissionService.createCourse('S1', course(programType))).rejects.toMatchObject(rejected);
    await expect(admissionService.createApplication('S1', 'u1', application(programType))).rejects.toMatchObject(rejected);
    await expect(
      admissionService.saveFormConfig('S1', { programType, fieldKey: 'k', label: 'K' } as any)
    ).rejects.toMatchObject(rejected);
    expect(state.saved).toEqual([]);
  });

  it('refuses school admissions in a college', async () => {
    state.type = 'college';
    await expect(admissionService.createApplication('C1', 'u1', application('school'))).rejects.toMatchObject(rejected);
  });

  it('defaults to the institution type instead of engineering', async () => {
    await admissionService.createApplication('S1', 'u1', application());
    await admissionService.createCourse('S1', course());
    state.type = 'college';
    await admissionService.createApplication('C1', 'u1', application());
    expect(state.saved.map((row) => row.programType)).toEqual(['school', 'school', 'engineering']);
  });

  it('lets an older course be edited without changing its type', async () => {
    state.course = { id: 'c1', programType: 'engineering', totalSeats: 10, quotas: [] };
    await admissionService.updateCourse('S1', 'c1', { programType: 'engineering', totalSeats: 20 } as any);
    expect(state.saved[0].totalSeats).toBe(20);
    await expect(
      admissionService.updateCourse('S1', 'c1', { programType: 'degree' } as any)
    ).rejects.toMatchObject(rejected);
  });
});
