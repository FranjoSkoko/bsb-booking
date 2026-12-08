// Zajednički prostor: dvije stranice (npr. Barbara i Iva) dijele salon i ne mogu raditi u isto vrijeme.
// Svaka stranica pita drugu koji su termini zauzeti i te termine ne nudi.
//
// Varijable okruženja (iste na obje strane, svaka s adresom one druge):
//   PARTNER_URL   adresa druge stranice, npr. https://barbaraskokobeauty.com
//   PARTNER_KEY   zajednička tajna (ista na obje strane)
//   PARTNER_NAME  ime za administraciju, npr. "Iva" (neobavezno)
// Uz to se u Postavkama → Dodatne mogućnosti uključuje "Zajednički prostor".
//
// Druga strana vraća samo vremena zauzetih termina (bez imena i podataka klijentica).
// Blokade (godišnji, slobodni dani) se ne dijele: Barbarin slobodan dan nije zauzet prostor.

import { timingSafeEqual } from 'node:crypto';

const TIMEOUT_MS = 2500;
const CACHE_MS = 20_000;
const cache = new Map();

export const partnerConfigured = () => Boolean(process.env.PARTNER_URL && process.env.PARTNER_KEY);
export const partnerName = () => process.env.PARTNER_NAME || 'drugi salon';

export function partnerEnabled(settings) {
  return Boolean(settings?.features?.sharedSpace) && partnerConfigured();
}

/** Provjera zajedničke tajne na dolaznom zahtjevu. */
export function partnerKeyOk(req) {
  const expected = process.env.PARTNER_KEY;
  const got = String(req.get('x-partner-key') || '');
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Zauzeti intervali druge stranice: { 'YYYY-MM-DD': [{start, end}] }.
 * fresh: bez predmemorije (koristi se pri spremanju rezervacije).
 * Ako druga stranica ne odgovori, vraća {} i zapisuje grešku: rezervacije ne smiju stati zbog nje.
 */
export async function partnerBusy(from, to, { fresh = false } = {}) {
  const key = `${from}|${to}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.map;
  try {
    const url = `${process.env.PARTNER_URL.replace(/\/$/, '')}/api/partner/busy?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const res = await fetch(url, { headers: { 'x-partner-key': process.env.PARTNER_KEY }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const map = {};
    for (const [d, list] of Object.entries(data.busy || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Array.isArray(list)) continue;
      map[d] = list
        .map((x) => ({ start: Number(x.start), end: Number(x.end), partner: true }))
        .filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start);
    }
    cache.set(key, { at: Date.now(), map });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return map;
  } catch (err) {
    console.error('[zajednički prostor] druga stranica ne odgovara:', err.message);
    return hit?.map || {};
  }
}

export function clearPartnerCache() {
  cache.clear();
}
