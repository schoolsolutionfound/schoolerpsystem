/**
 * Applies one SQL file from drizzle/ in a single transaction.
 * drizzle-kit push does not support PostgreSQL 18; see db-push-safe.cjs.
 *
 *   npx tsx scripts/apply-migration.ts 0002_institution_type_check.sql
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

async function main() {
  const file = basename(process.argv[2] || '');
  if (!file.endsWith('.sql')) throw new Error('Pass a file name from drizzle/, e.g. 0002_institution_type_check.sql');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL not set');

  const migration = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', file), 'utf8');
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await client.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL statement_timeout = '120s'`);
      await tx.unsafe(`SET LOCAL lock_timeout = '10s'`);
      await tx.unsafe(migration);
    });
    console.log(`${file} applied to ${new URL(url).hostname}`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error('Migration failed (rolled back):', e.message);
  process.exitCode = 1;
});
