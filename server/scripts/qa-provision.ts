/**
 * Creates the QA test school (QA001) and its admin, the same way the
 * developer console does. Safe to re-run: existing school/admin are kept.
 * Writes the admin login to ../.qa/test-accounts.json (gitignored).
 *
 *   npx tsx scripts/qa-provision.ts
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { developerService } from '../src/modules/developer/developer.service.js';
import { CreateInstitutionSchema } from '../src/modules/institutions/institution.schema.js';

const CODE = 'QA001';
const OUT = resolve(process.cwd(), '..', '.qa', 'test-accounts.json');

function newPassword() {
  return `Qa${randomBytes(6).toString('hex')}9`; // upper, lower, digit, 15 chars
}

(async () => {
  const store = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { institutionCode: CODE, accounts: {} };

  try {
    await developerService.createInstitution(
      CreateInstitutionSchema.parse({
        institutionCode: CODE,
        institutionName: 'QA Test School',
        institutionType: 'school',
        subjects: ['English', 'Mathematics', 'Science'],
        classes: ['Class 6', 'Class 7'],
        sections: ['A'],
        terms: [{ academicYear: '2026-27', terms: ['Term 1', 'Term 2'] }],
      }),
      'qa-provision',
    );
    console.log('created institution', CODE);
  } catch (e: any) {
    console.log('institution:', e?.code || e?.message);
  }

  if (!store.accounts.admin) {
    const password = newPassword();
    const email = 'qa.admin@qa001.test';
    await developerService.createAdmin(
      { fullName: 'QA Admin', email, password, institutionCode: CODE, role: 'admin' } as any,
      'qa-provision',
    );
    store.accounts.admin = { email, password, note: 'must change password on first login' };
    console.log('created admin', email);
  }

  mkdirSync(resolve(OUT, '..'), { recursive: true });
  writeFileSync(OUT, JSON.stringify(store, null, 2));
  console.log('saved to .qa/test-accounts.json');
  process.exit(0);
})().catch((e) => {
  console.error(e?.message || e);
  process.exit(1);
});
