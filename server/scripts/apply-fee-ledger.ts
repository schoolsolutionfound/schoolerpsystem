/**
 * Applies drizzle/0001_fee_ledger.sql in one transaction. Safe to re-run:
 * the migration is idempotent. Prints row counts afterwards.
 *
 *   npx tsx scripts/apply-fee-ledger.ts
 */
import { config } from 'dotenv';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import postgres from 'postgres';

config();

async function main() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const migration = readFileSync(join(__dirname, '..', 'drizzle', '0001_fee_ledger.sql'), 'utf8');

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
    const counts = await client.unsafe(`
      SELECT
        (SELECT count(*)::int FROM fee_installments)        AS installments,
        (SELECT count(*)::int FROM student_fee_charges)     AS charges,
        (SELECT count(*)::int FROM fee_payment_allocations) AS allocations,
        (SELECT count(*)::int FROM fee_payments)            AS payments,
        (SELECT count(*)::int FROM fee_payments fp
           WHERE NOT EXISTS (SELECT 1 FROM fee_payment_allocations a WHERE a.payment_id = fp.id)) AS unallocated_payments
    `);
    console.log('Migration 0001_fee_ledger applied.', counts[0]);
  } catch (e: any) {
    console.error('Migration failed (rolled back):', e.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main();
