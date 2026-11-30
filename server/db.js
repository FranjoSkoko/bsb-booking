import { createClient } from '@libsql/client';
import { DEFAULT_SERVICES, DEFAULT_SETTINGS } from './defaults.js';
import { phoneDigits } from './phone.js';

// Baza je Turso (libSQL/SQLite). Lokalno i u testovima može biti i datoteka: TURSO_DATABASE_URL=file:bsb.db
const DB_URL = process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL;
if (!DB_URL) {
  console.error('\n[BSB] Nedostaje TURSO_DATABASE_URL (i TURSO_AUTH_TOKEN). Napravite bazu na Tursu i dodajte varijable.\n');
  process.exit(1);
}
export const client = createClient({ url: DB_URL, authToken: process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN });

// ---------- prijevod upita ----------
// Upiti u aplikaciji su pisani u PostgreSQL obliku ($1, now(), = ANY($1), ::int). Ovdje se pretvaraju u SQLite.
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const cache = new Map();
export function toSqlite(sql) {
  let out = cache.get(sql);
  if (out) return out;
  out = sql
    .replace(/now\(\)\s*-\s*interval\s+'(\d+)\s+(\w+?)s?'/gi, (m, n, unit) => `strftime('%Y-%m-%dT%H:%M:%fZ','now','-${n} ${unit}s')`)
    .replace(/now\(\)/gi, NOW)
    .replace(/=\s*ANY\(\s*\$(\d+)\s*\)/gi, 'IN (SELECT value FROM json_each(?$1))')
    .replace(/::(?:int|integer|float|numeric|text|jsonb)\b/gi, '')
    .replace(/\s+FOR UPDATE\b/gi, '')
    .replace(/\$(\d+)/g, '?$1');
  cache.set(sql, out);
  return out;
}

function toArg(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return v;
  if (typeof v === 'object') return JSON.stringify(v); // nizovi (za ANY) i objekti (JSON stupci)
  return v;
}

// Stupci koji su u Postgresu bili JSONB ili BOOLEAN – vraćaju se u istom obliku kao prije
const JSON_COLS = new Set(['value', 'services', 'keys', 'redemptions', 'last_services']);
const BOOL_COLS = new Set(['active', 'open', 'rebook_optout']);

function toRow(row, columns) {
  const o = {};
  columns.forEach((c, i) => {
    let v = row[i];
    if (v instanceof ArrayBuffer) v = Buffer.from(v);
    else if (JSON_COLS.has(c) && typeof v === 'string' && /^[[{]/.test(v)) { try { v = JSON.parse(v); } catch { /* običan tekst */ } }
    else if (BOOL_COLS.has(c) && typeof v === 'number') v = v !== 0;
    o[c] = v;
  });
  return o;
}

async function run(target, sql, params = []) {
  try {
    const r = await target.execute({ sql: toSqlite(sql), args: params.map(toArg) });
    const rows = r.rows.map((row) => toRow(row, r.columns));
    return { rows, rowCount: r.columns.length ? rows.length : r.rowsAffected };
  } catch (err) {
    if (/UNIQUE constraint failed/i.test(err.message)) err.code = '23505'; // isti kod kao u Postgresu
    throw err;
  }
}

export const q = (text, params) => run(client, text, params);

/** Transakcija: upisi se rade jedan po jedan, pa se isti termin ne može zauzeti dvaput. */
export async function tx(fn) {
  const t = await client.transaction('write');
  try {
    const result = await fn({ query: (text, params) => run(t, text, params) });
    await t.commit();
    return result;
  } catch (err) {
    await t.rollback().catch(() => {});
    throw err;
  } finally {
    t.close();
  }
}

const TS = "TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL,
  duration INTEGER NOT NULL,
  slot_step INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  rebook_optout INTEGER NOT NULL DEFAULT 0,
  created_at ${TS}
);
CREATE INDEX IF NOT EXISTS clients_email_idx ON clients (lower(email));
CREATE INDEX IF NOT EXISTS clients_phone_idx ON clients (phone);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  duration INTEGER NOT NULL,
  services TEXT NOT NULL,
  total_price REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  admin_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'web',
  created_at ${TS},
  confirmed_at TEXT,
  cancelled_at TEXT,
  consent_at TEXT,
  reminder_sent_at TEXT,
  thanks_sent_at TEXT,
  cancelled_by TEXT,
  rebook_sent_at TEXT
);
CREATE INDEX IF NOT EXISTS bookings_date_idx ON bookings (date);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings (status);
CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  start_min INTEGER,
  end_min INTEGER,
  reason TEXT NOT NULL DEFAULT '',
  open INTEGER NOT NULL DEFAULT 0,
  created_at ${TS}
);
CREATE INDEX IF NOT EXISTS blocks_date_idx ON blocks (date);
CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at ${TS}
);
CREATE TABLE IF NOT EXISTS app_secrets (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  keys TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at ${TS},
  last_ok_at TEXT
);
CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  services TEXT NOT NULL,
  date TEXT NOT NULL,
  part TEXT NOT NULL DEFAULT 'bilo_kada',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ceka',
  created_at ${TS},
  notified_at TEXT
);
CREATE INDEX IF NOT EXISTS waitlist_date_idx ON waitlist (date);
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'vjencanje',
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  event_date TEXT NOT NULL,
  ready_by TEXT NOT NULL DEFAULT '',
  people INTEGER NOT NULL DEFAULT 1,
  location TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'novi',
  deposit REAL,
  deposit_sent_at TEXT,
  deposit_paid_at TEXT,
  admin_note TEXT NOT NULL DEFAULT '',
  created_at ${TS}
);
CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  amount REAL NOT NULL,
  balance REAL NOT NULL,
  buyer_name TEXT NOT NULL DEFAULT '',
  buyer_phone TEXT NOT NULL DEFAULT '',
  buyer_email TEXT NOT NULL DEFAULT '',
  recipient TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'naruceno',
  source TEXT NOT NULL DEFAULT 'web',
  expires_on TEXT,
  redemptions TEXT NOT NULL DEFAULT '[]',
  created_at ${TS},
  paid_at TEXT,
  payment TEXT NOT NULL DEFAULT 'salon'
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  rating INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  services TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'nova',
  created_at ${TS}
);
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER,
  kind TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at ${TS}
);
`;

export async function initDb() {
  await client.executeMultiple(SCHEMA);
  await client.execute('PRAGMA foreign_keys = ON').catch(() => {});
  const { rows } = await q('SELECT count(*)::int AS n FROM services');
  if (rows[0].n === 0) {
    for (const [i, s] of DEFAULT_SERVICES.entries()) {
      await q(
        `INSERT INTO services (id, category, name, description, price, duration, slot_step, active, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8)`,
        [s.id, s.category, s.name, s.description, s.price, s.duration, s.slot_step, i]
      );
    }
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(value)]);
  }
  // Staro zadano radno vrijeme (09–19, pon–sub) zamijeni novim s pauzom; ručno promijenjeno se ne dira
  const old = { open: '09:00', close: '19:00' };
  const oldHours = JSON.stringify({ 0: null, 1: old, 2: old, 3: old, 4: old, 5: old, 6: old });
  await q(`UPDATE settings SET value = $1 WHERE key = 'hours' AND json(value) = json($2)`, [JSON.stringify(DEFAULT_SETTINGS.hours), oldHours]);
  // Kontakt email je opet Gmail (info@ na domeni ostaje samo rezerva); ručno upisana druga adresa se ne dira
  await q(`UPDATE settings SET value = json_set(value, '$.email', $1) WHERE key = 'business' AND lower(json_extract(value, '$.email')) = $2`,
    [DEFAULT_SETTINGS.business.email, 'info@barbaraskokobeauty.com']);
  await fixAdminClients();
}

/**
 * Ručno upisani termini s Barbarinim brojem spajali su se u jednu klijenticu (po broju).
 * Makni njen broj s termina i klijentica, a svaki takav termin veži uz klijenticu s istim imenom.
 */
async function fixAdminClients() {
  const own = phoneDigits((await getSettings()).business.phone);
  if (own) {
    for (const table of ['bookings', 'clients']) {
      const { rows } = await q(`SELECT id, phone FROM ${table} WHERE phone <> ''${table === 'bookings' ? " AND source = 'admin'" : ''}`);
      const ids = rows.filter((r) => phoneDigits(r.phone) === own).map((r) => r.id);
      if (ids.length) await q(`UPDATE ${table} SET phone = '' WHERE id = ANY($1)`, [ids]);
    }
  }
  const { rows } = await q(
    `SELECT b.id, b.name FROM bookings b JOIN clients c ON c.id = b.client_id
     WHERE b.source = 'admin' AND b.name <> 'Obrisano' AND lower(b.name) <> lower(c.name)`
  );
  for (const b of rows) {
    const found = (await q('SELECT id FROM clients WHERE lower(name) = lower($1) ORDER BY id LIMIT 1', [b.name])).rows[0];
    const id = found ? found.id : (await q('INSERT INTO clients (name) VALUES ($1) RETURNING id', [b.name])).rows[0].id;
    await q('UPDATE bookings SET client_id = $2 WHERE id = $1', [b.id, id]);
  }
}

export async function getSettings() {
  const { rows } = await q('SELECT key, value FROM settings');
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows) out[r.key] = { ...(out[r.key] || {}), ...r.value };
  // Prazna adresa ili lokacija za kartu → zadana vrijednost salona
  for (const k of ['address', 'mapQuery']) if (!out.business[k]) out.business[k] = DEFAULT_SETTINGS.business[k];
  // Raniji zadani tekst za kartu zamijeni točnim koordinatama
  if (out.business.mapQuery === 'Elbas Apartman, Ivana Zajca, Široki Brijeg') out.business.mapQuery = DEFAULT_SETTINGS.business.mapQuery;
  return out;
}

export async function saveSetting(key, value) {
  await q(
    'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [key, JSON.stringify(value)]
  );
}

/** Dopuni „meta” (npr. kad je poslan pregled ili kopija) bez gaženja drugih polja. */
export async function updateMeta(patch) {
  await q(
    `INSERT INTO settings (key, value) VALUES ('meta', $1) ON CONFLICT (key) DO UPDATE SET value = json_patch(settings.value, EXCLUDED.value)`,
    [JSON.stringify(patch)]
  );
}

/** Tajne vrijednosti (ključevi za obavijesti, link kalendara) – ne idu u postavke koje vidi preglednik. */
export async function getSecret(key, create) {
  const cur = await q('SELECT value FROM app_secrets WHERE key = $1', [key]);
  if (cur.rowCount || !create) return cur.rows[0]?.value ?? null;
  await q('INSERT INTO app_secrets (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(create())]);
  return (await q('SELECT value FROM app_secrets WHERE key = $1', [key])).rows[0].value;
}

export async function setSecret(key, value) {
  await q('INSERT INTO app_secrets (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(value)]);
}

export async function getServices({ onlyActive = false } = {}) {
  const { rows } = await q(
    `SELECT id, category, name, description, price::float AS price, duration, slot_step, active, sort
     FROM services ${onlyActive ? 'WHERE active' : ''} ORDER BY sort, name`
  );
  return rows;
}
