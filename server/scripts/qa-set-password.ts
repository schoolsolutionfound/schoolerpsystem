/**
 * Sets a fresh password on a QA test account (QA001 only) and saves it to
 * ../.qa/test-accounts.json. For accounts whose temp password was emailed.
 *
 *   npx tsx scripts/qa-set-password.ts <accountKey>     e.g. parent
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { admin } from '../src/modules/shared/config/firebase.js';
import { dbFindByEmail } from '../src/modules/shared/db/index.js';

const FILE = resolve(process.cwd(), '..', '.qa', 'test-accounts.json');

(async () => {
  const key = process.argv[2];
  const store = JSON.parse(readFileSync(FILE, 'utf8'));
  const acct = store.accounts[key];
  if (!acct) throw new Error(`no account "${key}" in .qa/test-accounts.json`);
  const user: any = await dbFindByEmail(acct.email);
  if (!user || String(user.institutionCode).toUpperCase() !== 'QA001') {
    throw new Error('refusing: account is not in the QA001 test school');
  }
  const password = `QaTemp${randomBytes(3).toString('hex')}1`;
  const fb = await admin.auth().getUserByEmail(acct.email);
  await admin.auth().updateUser(fb.uid, { password });
  acct.password = password;
  acct.note = 'temp password; change on first login';
  writeFileSync(FILE, JSON.stringify(store, null, 2));
  console.log('password set for', key);
  process.exit(0);
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
