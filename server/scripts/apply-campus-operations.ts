/**
 * Applies drizzle/0002_campus_operations.sql in one transaction. Safe to
 * re-run: the migration only creates objects that do not exist yet.
 *
 *   npx tsx scripts/apply-campus-operations.ts
 */
import { config } from 'dotenv';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import postgres from 'postgres';

config();

async function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const migration = readFileSync(join(here, '..', 'drizzle', '0002_campus_operations.sql'), 'utf8');

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL not set');
    process.exit(1);
  }

  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await client.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL statement_timeout = '120s'`);
      await tx.unsafe(migration);
    });
    console.log('Migration 0002_campus_operations applied.');
  } catch (e: any) {
    console.error('Migration failed (rolled back):', e.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main();
