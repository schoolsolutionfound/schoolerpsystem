import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { idList, parseBody, requiredText, text } from '../validation.js';
import {
  GraduateStudentsSchema,
  PromoteStudentsSchema,
  UpdateInstitutionConfigSchema,
  UpdateStudentSchema,
  UpdateUserSchema,
} from '../../../admin/admin.schema.js';
import { CreateCampaignSchema, RegisterTokenSchema, SendBatchSchema } from '../../../notifications/notification.schema.js';
import { CreateAdmissionSchema, UpdateAdmissionStatusSchema } from '../../../admissions/admissions.schema.js';
import { CreateSchoolNoticeSchema } from '../../../announcements/announcements.schema.js';
import { CreateCounselingSchema } from '../../../counseling/counseling.schema.js';

function rejects(schema: z.ZodTypeAny, body: unknown) {
  try {
    parseBody(schema, body);
  } catch (err: any) {
    return err;
  }
  throw new Error('expected parseBody to throw');
}

describe('parseBody helper', () => {
  it('throws a 400 VALIDATION_ERROR naming the failing field', () => {
    const err = rejects(z.object({ name: requiredText(10) }), {});
    expect(err).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(err.message).toMatch(/^name:/);
  });

  it('treats a missing body as {}', () => {
    expect(parseBody(z.object({ a: z.string().optional() }), undefined)).toEqual({});
  });

  it('text() accepts numbers/booleans as strings and null as cleared', () => {
    const s = z.object({ a: text(5), b: text(5), c: text(5) });
    expect(parseBody(s, { a: 42, b: null, c: true })).toEqual({ a: '42', b: '', c: 'true' });
    expect(rejects(s, { a: '123456', b: '', c: '' }).message).toMatch(/^a:/);
  });

  it('idList() bounds the number of ids', () => {
    expect(rejects(z.object({ ids: idList(2) }), { ids: [] }).statusCode).toBe(400);
    expect(rejects(z.object({ ids: idList(2) }), { ids: ['a', 'b', 'c'] }).statusCode).toBe(400);
  });
});

describe('admin body schemas', () => {
  it('strips fields the services never read (no mass assignment)', () => {
    const out = parseBody(UpdateUserSchema, { fullName: 'A', institutionCode: 'OTHER', firebaseUid: 'x' });
    expect(out).toEqual({ fullName: 'A' });
  });

  it('accepts the app payloads as sent', () => {
    expect(() => parseBody(UpdateStudentSchema, { firstName: 'A', phone: 9876543210, tenthPercentage: 88.5, email: '' })).not.toThrow();
    expect(() =>
      parseBody(UpdateInstitutionConfigSchema, {
        departments: ['CSE'],
        classSubjects: { 'CSE-1': ['Maths'] },
        terms: [{ academicYear: '2026', terms: ['T1'] }],
        maintenanceEnabled: true,
        clearStructure: true,
      })
    ).not.toThrow();
  });

  it('rejects wrong shapes that used to crash or corrupt config', () => {
    expect(rejects(UpdateInstitutionConfigSchema, { departments: 'CSE' }).message).toMatch(/^departments:/);
    expect(rejects(UpdateStudentSchema, { email: 'not-an-email' }).message).toMatch(/^email:/);
    expect(rejects(PromoteStudentsSchema, { targetClassSectionId: 'c1' }).message).toMatch(/^studentIds:/);
    expect(rejects(GraduateStudentsSchema, { studentIds: 'abc' }).statusCode).toBe(400);
  });
});

describe('notification body schemas', () => {
  it('validates token registration platform', () => {
    expect(parseBody(RegisterTokenSchema, { token: 't', platform: 'ios' })).toEqual({ token: 't', platform: 'ios', deviceName: '' });
    expect(rejects(RegisterTokenSchema, { token: 't', platform: 'symbian' }).message).toMatch(/^platform:/);
  });

  it('bounds batch sends and rejects unknown priorities', () => {
    expect(rejects(SendBatchSchema, { recipientIds: [], title: 't', body: 'b' }).message).toMatch(/^recipientIds:/);
    expect(rejects(SendBatchSchema, { recipientIds: ['u1'], title: 't', body: 'b', priority: 'mega' }).message).toMatch(/^priority:/);
  });

  it('requires a campaign to select some audience', () => {
    expect(rejects(CreateCampaignSchema, { title: 't', body: 'b', target: {} }).statusCode).toBe(400);
    expect(() => parseBody(CreateCampaignSchema, { title: 't', body: 'b', target: { roles: ['parent'] } })).not.toThrow();
  });
});

describe('admissions, notices and counseling schemas', () => {
  it('validates an admission application', () => {
    const ok = parseBody(CreateAdmissionSchema, {
      schoolId: 'GIS001',
      childFullName: 'Kid',
      childAge: '6',
      childGender: 'Female',
      gradeApplyingFor: '1',
    });
    expect(ok.childAge).toBe(6);
    expect(ok.childGender).toBe('female');
    expect(rejects(CreateAdmissionSchema, { schoolId: 'GIS001', childFullName: 'Kid', childAge: 6, childGender: 'x', gradeApplyingFor: '1' }).message).toMatch(/^childGender:/);
  });

  it('keeps the allowed-status message for admission status updates', () => {
    expect(rejects(UpdateAdmissionStatusSchema, { status: 'hacked' }).message).toMatch(/Invalid status. Must be one of/);
  });

  it('drops a client-supplied author from notices', () => {
    const out = parseBody(CreateSchoolNoticeSchema, { title: 'T', content: 'C', author: 'Someone Else' });
    expect(out).not.toHaveProperty('author');
  });

  it('validates counseling categories and dates', () => {
    expect(() =>
      parseBody(CreateCounselingSchema, { studentId: 's', studentName: 'S', concernCategory: 'family', date: '2026-12-13' })
    ).not.toThrow();
    expect(rejects(CreateCounselingSchema, { studentId: 's', studentName: 'S', concernCategory: 'other' }).statusCode).toBe(400);
    expect(rejects(CreateCounselingSchema, { studentId: 's', studentName: 'S', concernCategory: 'family', date: '13/12/2026' }).message).toMatch(/^date:/);
  });
});
