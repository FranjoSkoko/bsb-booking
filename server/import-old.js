// Jednokratni prijenos podataka sa stare stranice (Railway, PostgreSQL) u ovu bazu (Turso).
// Uključuje se samo varijablom IMPORT_KEY; nakon prijenosa varijablu treba obrisati.
// Stara stranica daje sve preko svoje sigurnosne kopije (/api/admin/backup.json) i javnih slika (/api/gallery/:id).
import { client } from './db.js';

const TABLES = ['settings', 'services', 'clients', 'bookings', 'blocks', 'waitlist', 'inquiries', 'vouchers', 'reviews'];
const NUMERIC = new Set(['price', 'total_price', 'deposit', 'amount', 'balance']);

function val(col, v) {
  if (v === null || v === undefined) return null;
  if (NUMERIC.has(col)) return Number(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (Buffer.isBuffer(v)) return v;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

async function columns(t) {
  return (await client.execute(`PRAGMA table_info(${t})`)).rows.map((r) => r.name);
}

function insertStmt(t, cols, row) {
  const use = cols.filter((c) => c in row);
  return { sql: `INSERT OR REPLACE INTO ${t} (${use.join(', ')}) VALUES (${use.map(() => '?').join(', ')})`, args: use.map((c) => val(c, row[c])) };
}

export async function importFromOld(oldUrl, password) {
  const base = oldUrl.replace(/\/$/, '');
  const login = await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
  if (!login.ok) throw new Error(`Prijava na staru stranicu nije uspjela (HTTP ${login.status}).`);
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const res = await fetch(`${base}/api/admin/backup.json`, { headers: { cookie } });
  if (!res.ok) throw new Error(`Kopija sa stare stranice nije preuzeta (HTTP ${res.status}).`);
  return importBackup(await res.json(), base);
}

/** Upiši sigurnosnu kopiju (isti oblik kao /api/admin/backup.json). Slike samo ako je zadana stara adresa. */
export async function importBackup(data, base = null) {
  if (!data?.tables) throw new Error('To nije sigurnosna kopija aplikacije.');
  const report = {};
  for (const t of TABLES) {
    const rows = data.tables[t] || [];
    const cols = await columns(t);
    const stmts = rows.map((r) => insertStmt(t, cols, r));
    // Postavke i usluge: stare vrijednosti zamjenjuju zadane koje je nova baza upisala pri pokretanju
    if (t === 'settings') stmts.unshift({ sql: 'DELETE FROM settings', args: [] });
    if (t === 'services') stmts.unshift({ sql: 'DELETE FROM services', args: [] });
    for (let i = 0; i < stmts.length; i += 200) await client.batch(stmts.slice(i, i + 200), 'write');
    report[t] = rows.length;
  }

  // Slike: popis iz kopije, sadržaj s javne adrese
  const gcols = await columns('gallery');
  let photos = 0;
  if (base) await client.execute('DELETE FROM gallery');
  for (const g of base ? data.tables.gallery || [] : []) {
    const img = await fetch(`${base}/api/gallery/${g.id}`);
    if (!img.ok) continue;
    const buf = Buffer.from(await img.arrayBuffer());
    await client.execute(insertStmt('gallery', gcols, { ...g, mime: g.mime || (img.headers.get('content-type') || '').split(';')[0], data: buf }));
    photos++;
  }
  report.gallery = photos;

  // Provjera: broj redaka u novoj bazi
  const counts = {};
  for (const t of [...TABLES, 'gallery']) counts[t] = Number((await client.execute(`SELECT count(*) AS n FROM ${t}`)).rows[0].n);
  return { imported: report, nowInDb: counts, backupCreated: data.created_at };
}
