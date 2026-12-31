// Server-side developer tool. Never bundled into the app.
// Usage: DATABASE_URL=postgresql://... node scripts/db.mjs <migrate|test>
//   migrate: applies supabase/migrations/*.sql in order (files are idempotent)
//   test:    runs supabase/tests/*.sql inside a transaction that is always rolled back
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const [cmd] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url || !['migrate', 'test'].includes(cmd)) {
  console.error('Usage: DATABASE_URL=postgresql://... node scripts/db.mjs <migrate|test>');
  process.exit(1);
}

const dir = cmd === 'migrate' ? 'supabase/migrations' : 'supabase/tests';
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
client.on('notice', (n) => cmd === 'test' && console.log(`  ${n.message}`));
await client.connect();

let failed = false;
for (const file of files) {
  const sql = readFileSync(join(dir, file), 'utf8');
  try {
    await client.query('begin');
    await client.query(sql);
    await client.query(cmd === 'migrate' ? 'commit' : 'rollback');
    console.log(`✓ ${file}`);
  } catch (e) {
    await client.query('rollback');
    console.error(`✗ ${file}: ${e.message}${e.where ? `\n  ${e.where}` : ''}`);
    failed = true;
    break;
  }
}
await client.end();
process.exit(failed ? 1 : 0);
