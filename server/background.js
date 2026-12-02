// Posao u pozadini (mailovi, obavijesti) nakon što je odgovor već poslan.
// Na Vercelu se funkcija zamrzne čim pošalje odgovor, pa bi se takav posao prekinuo
// (mail se ne pošalje ili kasnije javi "timeout"). waitUntil drži funkciju živom dok posao ne završi.
// Isto radi paket @vercel/functions; ovdje bez dodatne ovisnosti. Lokalno i na Railwayu samo pusti posao.
const CTX = Symbol.for('@vercel/request-context');

export function keepAlive(promise) {
  try {
    globalThis[CTX]?.get?.()?.waitUntil?.(promise);
  } catch { /* nije Vercel */ }
  return promise;
}
