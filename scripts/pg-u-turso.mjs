// Jednokratni prijenos podataka iz PostgreSQL-a (Railway) u Turso.
// Pokretanje: PG_URL=postgres://... TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... node scripts/pg-u-turso.mjs
// Turso baza mora biti prazna (ili s tek napravljenim tablicama); postojeći retci s istim id-om se prepisuju.
import pg from 'pg';

const PG_URL = process.env.PG_URL;
if (!PG_URL || !process.env.TURSO_DATABASE_URL) {
  console.error('Treba PG_URL (stara baza) i TURSO_DATABASE_URL (+ TURSO_AUTH_TOKEN).');
  process.exit(1);
}
const { client, initDb } = await import('../server/db.js');

// Redoslijed: prvo tablice na koje drugi pokazuju
const TABLES = ['settings', 'services', 'clients', 'bookings', 'blocks', 'gallery', 'app_secrets', 'push_subscriptions',
  'waitlist', 'inquiries', 'vouchers', 'reviews', 'email_log'];

const src = new pg.Client({ connectionString: PG_URL, ssl: /railway|sslmode=require/.test(PG_URL) ? { rejectUnauthorized: false } : undefined });
await src.connect();
await initDb(); // tablice u Tursu (initDb doda i zadane postavke/usluge, prepisat će ih podaci niže)

function val(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v)) return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

const NUMERIC = new Set(['price', 'total_price', 'deposit', 'amount', 'balance']);
let total = 0;
for (const t of TABLES) {
  const exists = (await src.query('SELECT to_regclass($1) AS t', [t])).rows[0].t;
  if (!exists) { console.log(`${t}: nema u staroj bazi`); continue; }
  const cols = (await client.execute(`PRAGMA table_info(${t})`)).rows.map((r) => r.name);
  const { rows } = await src.query(`SELECT * FROM ${t} ORDER BY 1`);
  const stmts = [];
  for (const r of rows) {
    const use = cols.filter((c) => c in r);
    const args = use.map((c) => (NUMERIC.has(c) && r[c] != null ? Number(r[c]) : val(r[c])));
    stmts.push({ sql: `INSERT OR REPLACE INTO ${t} (${use.join(', ')}) VALUES (${use.map(() => '?').join(', ')})`, args });
  }
  // Manje serije, da velike slike ne prelaze ograničenje jednog zahtjeva
  const size = t === 'gallery' ? 2 : 200;
  for (let i = 0; i < stmts.length; i += size) await client.batch(stmts.slice(i, i + size), 'write');
  const n = (await client.execute(`SELECT count(*) AS n FROM ${t}`)).rows[0].n;
  console.log(`${t}: ${rows.length} prebačeno, u Tursu ${n}`);
  total += rows.length;
}
await src.end();
console.log(`Gotovo: ${total} redaka.`);
