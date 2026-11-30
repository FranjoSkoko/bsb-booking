// Pokretanje na običnom serveru (Railway, lokalno): aplikacija stalno radi i sama pokreće podsjetnike.
// Na Vercelu se koristi api/index.js, a podsjetnike pokreće Vercel Cron preko /api/cron.
import app from './app.js';
import { baseUrl, emailConfigured } from './email.js';
import { startScheduler } from './scheduler.js';

// ---------- pokretanje ----------

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[BSB] Aplikacija radi na ${baseUrl()} (port ${PORT})`);
  if (!process.env.ADMIN_PASSWORD) console.warn('[BSB] Upozorenje: ADMIN_PASSWORD nije postavljen – administracija je zaključana.');
  if (Boolean(process.env.MAIL_RELAY_URL) !== Boolean(process.env.MAIL_RELAY_KEY)) {
    console.warn('[BSB] Upozorenje: za slanje preko Google skripte trebaju obje varijable, MAIL_RELAY_URL i MAIL_RELAY_KEY.');
  }
  if (!emailConfigured()) console.warn('[BSB] Upozorenje: slanje emailova nije podešeno (MAIL_RELAY_URL / MAIL_RELAY_KEY ili SMTP_USER / SMTP_PASS) – emailovi se ne šalju.');
});
if (process.env.DISABLE_SCHEDULER !== '1') startScheduler();
