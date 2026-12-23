import { beforeEach, describe, expect, it, vi } from 'vitest';
import { academicsRepository } from '../academics.repository.js';
import { academicsService } from '../academics.service.js';

const existing = { id: 'cs1', institutionCode: 'TST001', name: 'Class 6 A', department: 'Class 6', academicYear: 'A', section: 'A' };
const input = { name: 'Class1', department: 'Class 6', academicYear: 'A', section: 'A', classTeacherId: '' };

describe('one record per class and section', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(academicsRepository, 'listClassSections').mockResolvedValue([existing] as any);
    vi.spyOn(academicsRepository, 'getClassSectionById').mockResolvedValue(existing as any);
    vi.spyOn(academicsRepository, 'getCurrentAcademicSession').mockResolvedValue(undefined as any);
    vi.spyOn(academicsRepository, 'createClassSection').mockImplementation(async (d: any) => d);
    vi.spyOn(academicsRepository, 'updateClassSection').mockImplementation(async (_id: string, d: any) => d);
  });

  it('refuses the same class and section under another name', async () => {
    await expect(academicsService.createClassSection('TST001', input)).rejects.toMatchObject({ statusCode: 409 });
    await expect(academicsService.createClassSection('TST001', { ...input, academicYear: '' })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('allows another section, and the same section in another college year', async () => {
    await expect(
      academicsService.createClassSection('TST001', { ...input, name: 'Class 6 B', academicYear: 'B', section: 'B' })
    ).resolves.toBeTruthy();
    await expect(
      academicsService.createClassSection('TST001', { ...input, name: 'Y2', academicYear: '2nd Year' })
    ).resolves.toBeTruthy();
  });

  it('lets a class be edited without clashing with itself', async () => {
    await expect(academicsService.updateClassSection('TST001', 'cs1', { classTeacherId: '' })).resolves.toBeTruthy();
    await expect(academicsService.updateClassSection('TST001', 'cs1', { ...input, section: 'B' })).resolves.toBeTruthy();
  });
});
