/**
 * Copy ALL data from the previous Neon database into the new one.
 *
 * Source: DATABASE_URL in the repo-root .env
 * Target: DATABASE_URL in server/.env
 *
 * Strategy:
 *  - Truncate target tables (re-runnable).
 *  - Copy each table with every column cast to text, so timestamps, numerics,
 *    jsonb, arrays and bytea round-trip exactly and the server casts back.
 *  - Insert in FK-safe order via retry passes; per-row fallback for self-refs.
 *
 * Run with the DNS shim (this machine's resolver refuses .neon.tech):
 *   $env:NODE_OPTIONS="--import ./scripts/dns-shim.mjs"; node scripts/migrate-data.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

function readEnv(file) {
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

function clean(url) {
  let u = url.replace(/([?&])channel_binding=[^&]*/g, '');
  u = u.replace(/[?&]$/, '');
  if (!u.includes('?') && u.includes('&')) u = u.replace('&', '?');
  return u;
}

const q = (id) => `"${String(id).replace(/"/g, '""')}"`;

const rootEnv = readEnv(path.resolve(process.cwd(), '..', '.env'));
const srvEnv = readEnv(path.resolve(process.cwd(), '.env'));
const OLD_URL = clean(rootEnv.DATABASE_URL || '');
const NEW_URL = clean(srvEnv.DATABASE_URL || '');
if (!OLD_URL || !NEW_URL) throw new Error('Missing DATABASE_URL (old in ../.env, new in ./.env)');

const oldSql = postgres(OLD_URL, { max: 4, connect_timeout: 20 });
const newSql = postgres(NEW_URL, { max: 4, connect_timeout: 20 });

async function columns(sql, table) {
  const rows = await sql`
    select column_name, is_generated
    from information_schema.columns
    where table_schema = 'public' and table_name = ${table}
    order by ordinal_position`;
  return rows.filter((r) => r.is_generated !== 'ALWAYS').map((r) => r.column_name);
}

async function main() {
  const oldTables = (
    await oldSql`
      select table_name from information_schema.tables
      where table_schema='public' and table_type='BASE TABLE' and table_name <> 'drizzle_migrations'
      order by table_name`
  ).map((r) => r.table_name);

  const newTables = new Set(
    (
      await newSql`
        select table_name from information_schema.tables
        where table_schema='public' and table_type='BASE TABLE' and table_name <> 'drizzle_migrations'`
    ).map((r) => r.table_name)
  );

  const skipped = oldTables.filter((t) => !newTables.has(t));
  const tables = oldTables.filter((t) => newTables.has(t));

  console.log(`Source tables: ${oldTables.length} | target tables: ${newTables.size} | will copy: ${tables.length}`);
  if (skipped.length) console.log(`Skipping (not in target schema): ${skipped.join(', ')}`);

  // Fresh target state (safe: this is the new DB we are populating).
  const allTarget = [...newTables].map(q).join(', ');
  await newSql.unsafe(`TRUNCATE TABLE ${allTarget} RESTART IDENTITY CASCADE`);
  console.log('Truncated target tables.');

  // Precompute columns
  const meta = {};
  for (const t of tables) {
    const oldCols = await columns(oldSql, t);
    const newCols = new Set(await columns(newSql, t));
    const usable = oldCols.filter((c) => newCols.has(c));
    const dropped = oldCols.filter((c) => !newCols.has(c));
    meta[t] = { usable, dropped };
    if (dropped.length) console.log(`  ! ${t}: dropping source-only columns: ${dropped.join(', ')}`);
  }

  const oldCounts = {};
  const newCounts = {};

  async function insertBatch(t, usable, rows) {
    const selectCols = usable.map((c) => `${q(c)}::text AS ${q(c)}`).join(', ');
    const data = await oldSql.unsafe(`SELECT ${selectCols} FROM ${q(t)}`);
    oldCounts[t] = data.length;
    if (data.length === 0) return;

    const BATCH = 500;
    for (let i = 0; i < data.length; i += BATCH) {
      const chunk = data.slice(i, i + BATCH).map((r) => {
        const o = {};
        for (const c of usable) o[c] = r[c];
        return o;
      });
      await newSql`insert into ${newSql(t)} ${newSql(chunk, ...usable)} on conflict do nothing`;
    }
  }

  async function insertRowByRow(t, usable) {
    const selectCols = usable.map((c) => `${q(c)}::text AS ${q(c)}`).join(', ');
    const data = await oldSql.unsafe(`SELECT ${selectCols} FROM ${q(t)}`);
    oldCounts[t] = data.length;
    let pending = data;
    while (pending.length) {
      const failed = [];
      for (const r of pending) {
        const o = {};
        for (const c of usable) o[c] = r[c];
        try {
          await newSql`insert into ${newSql(t)} ${newSql([o], ...usable)} on conflict do nothing`;
        } catch (e) {
          if (e.code === '23503') failed.push(o);
          else throw e;
        }
      }
      if (failed.length === pending.length) {
        throw new Error(`${t}: ${failed.length} row(s) still violate a foreign key (circular/non-null FK)`);
      }
      pending = failed;
    }
  }

  const pendingTables = new Set(tables);
  let progress = true;
  while (pendingTables.size && progress) {
    progress = false;
    for (const t of [...pendingTables]) {
      const { usable } = meta[t];
      try {
        await insertBatch(t, usable, null);
        pendingTables.delete(t);
        progress = true;
        console.log(`  OK ${t}`);
      } catch (e) {
        if (e.code === '23503') {
          console.log(`  .. ${t}: FK order, retrying after predecessors`);
        } else {
          throw e;
        }
      }
    }
  }

  // Tables blocked by FK ordering: per-row fallback
  for (const t of [...pendingTables]) {
    const { usable } = meta[t];
    console.log(`  => ${t}: per-row fallback`);
    try {
      await insertRowByRow(t, usable);
      pendingTables.delete(t);
    } catch (e) {
      console.log(`  âœ– ${t}: ${e.message}`);
    }
  }

  // Verify counts
  console.log('\nPer-table counts (source -> target):');
  let mismatches = 0;
  for (const t of tables) {
    const c = await newSql.unsafe(`select count(*)::int as n from ${q(t)}`);
    newCounts[t] = c[0].n;
    if (newCounts[t] !== oldCounts[t]) {
      mismatches++;
      console.log(`  MISMATCH ${t}: ${oldCounts[t] ?? '?'} -> ${newCounts[t]}`);
    }
  }
  console.log(mismatches === 0 ? 'All tables match.' : `${mismatches} table(s) mismatched.`);

  await oldSql.end({ timeout: 5 });
  await newSql.end({ timeout: 5 });
  process.exit(mismatches === 0 && pendingTables.size === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('MIGRATION FAILED:', e);
  await oldSql.end({ timeout: 5 }).catch(() => {});
  await newSql.end({ timeout: 5 }).catch(() => {});
  process.exit(1);
});
