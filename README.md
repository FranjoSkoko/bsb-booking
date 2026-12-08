# Barbara Skoko Beauty – online rezervacije

Web aplikacija za rezervaciju termina (makeup i obrve, Široki Brijeg). Klijentica u 3 koraka odabere uslugu, datum i vrijeme i upiše svoje podatke, a Barbara u administraciji potvrđuje termine. Sve je na hrvatskom i u stilu brenda.

## Što aplikacija radi

**Za klijentice**
- Stranica s O meni, radovima (obrve prije i poslije, šminka i lookovi, s povećanjem fotografija), savjetima za pripremu i kontaktom s kartom. Cjenik je dodatna sekcija koja se uključuje u Postavkama.
- Zadane fotografije radova su u `public/assets/radovi/` (popis `BROWS` i `LOOKS` u `public/js/booking.js`). Barbara dodaje nove u administraciji (Postavke → Radovi): lookovi se izrežu na 960×1280 (3:4), a parovi obrva na 1200×900 (4:3), uz mogućnost okretanja. Nove idu na vrh (najnovija prva), ispred zadanih, a na stranici se prikazuju po četiri looka i dva para obrva, uz gumbe „Više lookova” i „Prikaži više” kad ih ima više.
- Rezervacija u 3 koraka: usluga (može i više usluga zaredom, s ukupnom cijenom i trajanjem) → datum i slobodan termin → podaci i privola.
- Termini: šminkanje svakih 60 min, obrve i lice svakih 30 min, pon–pet 08:30–12:30 i 16:30–20:30, sub 08:30–16:30 (mijenja se u Postavke → Radno vrijeme; dodatne termine za određeni dan Barbara otvara u Kalendaru → „+ Dodatni termini”), najranije 2 h i najkasnije 60 dana unaprijed. Termin mora cijeli stati prije ili poslije pauze, a svaka rezervacija automatski zatvara termine koji bi se s njom preklapali (npr. šminkanje u 19:30 zatvara obrve u 20:00). Nema dvostrukih rezervacija.
- Nakon slanja: potvrda u aplikaciji, email, stranica „Moja rezervacija” (status, dodavanje u kalendar, otkazivanje do 24 h prije; kasnije gumbi Nazovite i WhatsApp).
- Aplikacija se može instalirati na mobitel (PWA) i pamti podatke klijentice za sljedeću rezervaciju.

**Za Barbaru (`/admin`)**
- Danas i sutra na prvom mjestu, zahtjevi na čekanju s gumbima Potvrdi / Odbij.
- Kalendar (tjedan i mjesec), ručni upis termina (telefonom dogovoreni), pomicanje termina, „nije došla”.
- Blokiranje dana ili sati (godišnji, privatne obaveze).
- Karton klijentica: povijest posjeta, naknadno upisivanje imena, mobitela, emaila i bilješki (vrijedi i za nadolazeće termine), spajanje dvije kartice iste osobe, brisanje podataka na zahtjev.
- Dodatne mogućnosti (Postavke → Dodatne mogućnosti, svaka ima prekidač):
  - Obavijesti na mobitel (Web Push) za nove zahtjeve, otkazivanja i upise na listu čekanja. Na iPhoneu administraciju treba dodati na početni zaslon (Safari → Dijeli → Dodaj na početni zaslon). Ključevi se stvore sami; po želji se mogu zadati varijablama VAPID_PUBLIC_KEY i VAPID_PRIVATE_KEY.
  - Tjedna sigurnosna kopija: ponedjeljkom ujutro na Barbarin email stiže JSON sa svim podacima (bez slika) i CSV termina. Može se poslati ili preuzeti i ručno.
  - Lista čekanja: na stranici za rezervaciju klijentica se upiše za dan; kad se termin oslobodi (otkazivanje, odbijanje, pomicanje, brisanje blokade), dobije email sa slobodnim vremenima i linkom. Upisi se vide pod Zahtjevi.
  - Kalendar na mobitelu: tajni link `/kalendar/<token>.ics` na koji se iPhone ili Google kalendar pretplati; sadrži dogovorene termine i blokade od prije 60 dana nadalje. Link se može zamijeniti novim.
  - Praznici (`server/holidays.js`, Uskrs se računa sam): odabrani praznici zatvoreni su za online rezervacije i listu čekanja; Barbara i dalje može ručno upisati termin.
  - Podsjetnik za novi termin: N dana nakon usluge (po kategoriji, npr. obrve 35) klijentica dobije email s linkom na istu uslugu, osim ako već ima novi termin; najviše jednom u 14 dana, s odjavom jednim klikom.
  - Recenzije: email zahvale dobije gumb „Ocijenite termin” (`/recenzija/<token>`), Barbara ih objavljuje pod Klijentice, a objavljene se vide u sekciji „Dojmovi”.
  - Poklon bonovi: narudžba na stranici, Barbara označi plaćeno (kupac dobije bon za ispis `/bon/<token>`), u salonu se iskorištava po kodu, i djelomično. Bon se može napraviti i u salonu.
  - Vjenčanja i svečanosti: obrazac za upit na stranici, upiti pod Zahtjevi, upute za kaparu i potvrda datuma jednim dodirom.
  - Zajednički prostor: dvije stranice koje dijele salon (npr. Barbara i Iva) pitaju jedna drugu koja su vremena zauzeta (`/api/partner/busy`, zaštićeno zajedničkom tajnom) i ta vremena ne nude. Dijele se samo vremena termina, bez podataka klijentica; blokade se ne dijele. Potrebne varijable: `PARTNER_URL` (adresa druge stranice), `PARTNER_KEY` (ista tajna na obje strane), `PARTNER_NAME` (ime za administraciju). Ako druga stranica ne odgovara, rezervacije rade dalje bez te provjere. U administraciji se termini druge strane vide kao „Prostor zauzet”.
  - Obavijesti, kopija i lista čekanja uključene su po zadanom; ostalih šest su isključene dok ih Barbara ne upali.
- Analitika (mjesec, godina, sve): promet od odrađenih termina, odrađeno / otkazano / nije došla, promet po mjesecima, usluge, dani i sati, nove i povratne klijentice, popunjenost radnog vremena, klijentice kojima je vrijeme za poruku i preuzimanje termina za Excel (CSV). Odrađeno = potvrđen termin koji je prošao.
- Postavke: usluge i cijene, radno vrijeme, pravila, adresa, fotografija za „O meni” (zadana je `public/assets/photos/barbara-o-meni.jpg`), radovi, probni emailovi i popis poslanih emailova.
- Link za Instagram bio: `/rezerviraj` (ili `/rezerviraj?usluga=sminkanje`).

**Emailovi (automatski)**
1. Zahtjev zaprimljen → klijentici
2. Novi zahtjev → Barbari, s gumbima Potvrdi / Odbij (jedan dodir s mobitela)
3. Termin potvrđen → klijentici (s datotekom za kalendar)
4. Podsjetnik 24 h prije → klijentici
5. Termin odbijen → klijentici
6. Termin otkazan → klijentici (i Barbari kad otkaže klijentica)
7. Hvala + recenzija → klijentici dan nakon termina
8. Termin promijenjen → klijentici (kad ga Barbara pomakne)
Uz to Barbara svako jutro u 7:00 dobiva pregled dana.

## Pokretanje na Vercelu (baza Turso)

Vercel objavi svaku izmjenu s GitHuba (grana `main`). Sve adrese idu kroz Express aplikaciju (`api/index.js`), a podsjetnike i ostale zadatke svakih 5 minuta pokreće Vercel Cron (`/api/cron`, vidi `vercel.json`).

1. Na <https://turso.tech> napravite bazu (regija Frankfurt) i token za nju.
2. Na Vercelu: **Add New → Project → bsb-booking**, pa u **Settings → Environment Variables** dodajte:

   | Ime | Vrijednost |
   |---|---|
   | `TURSO_DATABASE_URL` | `libsql://...turso.io` |
   | `TURSO_AUTH_TOKEN` | token baze |
   | `ADMIN_PASSWORD` | lozinka za administraciju |
   | `SESSION_SECRET` | dugi nasumični niz znakova |
   | `CRON_SECRET` | nasumični niz; Vercel Cron ga šalje u zaglavlju |
   | `PUBLIC_URL` | `https://barbaraskokobeauty.com` |
   | `MAIL_RELAY_URL` / `MAIL_RELAY_KEY` | Google skripta za mailove (vidi niže) |
   | `DISABLE_SCHEDULER` | `1` |

3. Tablice se naprave same pri prvom pokretanju. Podaci iz stare PostgreSQL baze prenose se jednom naredbom:
   `PG_URL=postgres://... TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node scripts/pg-u-turso.mjs`

Lokalno: `TURSO_DATABASE_URL=file:bsb.db ADMIN_PASSWORD=... SESSION_SECRET=... npm start`.

## Mailovi preko Google skripte (Railway)
Skripta šalje mailove s Barbarinog Gmaila preko HTTPS-a, besplatno, do oko 100 primatelja dnevno
(jedna rezervacija potroši 4–5 mailova). Prijavljeni kao barbaraskokobeauty@gmail.com:
1. Otvorite <https://script.google.com> → **Novi projekt**, obrišite sadržaj i zalijepite datoteku `gmail-skripta.gs` iz ovog repozitorija.
2. U retku `const KLJUC = '...'` upišite dugi nasumični ključ (isti ide u `MAIL_RELAY_KEY`) i spremite.
3. Gore odaberite funkciju **proba** i kliknite **Pokreni**. Google traži dopuštenje: odaberite Barbarin račun → *Napredno* → *Idi na projekt (nesigurno)* → **Dopusti**. Stiže mail „BSB: skripta za mailove radi”.
4. **Implementiraj → Nova implementacija** → vrsta **Web-aplikacija**, *Izvrši kao*: **Ja**, *Tko ima pristup*: **Svi** → **Implementiraj**.
5. Kopirajte URL web-aplikacije (završava s `/exec`) u `MAIL_RELAY_URL`.

Ako kasnije promijenite skriptu, napravite **Implementiraj → Upravljanje implementacijama → Uredi → Nova verzija**, da URL ostane isti.

### Adresa info@barbaraskokobeauty.com
Rezervna adresa: mail na `info@` Cloudflare (Email Routing) prosljeđuje u Barbarin Gmail. Glavna adresa salona je `barbaraskokobeauty@gmail.com` (Postavke → Email salona); nju klijentice vide na stranici i na nju odgovaraju.
Mailovi aplikacije odlaze s Gmaila (skripta koristi samo MailApp, pa joj ne treba dopuštenje za čitanje Gmaila).
Obavijesti Barbari idu izravno na Gmail preko varijable `ADMIN_EMAIL=barbaraskokobeauty@gmail.com`, jer Gmail ne prikazuje u Primljenoj pošti vlastite mailove koji mu se vrate preko prosljeđivanja.

### Gmail App password (samo za SMTP)
Gmail ne dopušta slanje s običnom lozinkom. Na računu barbaraskokobeauty@gmail.com:
1. Uključite **dvostruku provjeru** (Google račun → Sigurnost → Potvrda u dva koraka).
2. Otvorite <https://myaccount.google.com/apppasswords>, napravite lozinku s imenom „BSB rezervacije”.
3. Dobivenih 16 znakova (bez razmaka) upišite kao `SMTP_PASS`.

Nakon toga u administraciji (Postavke → Email) kliknite **Pošalji probne emailove**. Linkovi u probnim emailovima otvaraju primjer rezervacije (sutra u 10:00), a Potvrdi/Odbij samo stranicu „Ovo je probni email”.

### Ako koristite Autoscale umjesto Reserved VM
Autoscale „spava” kad nema posjeta pa podsjetnici kasne. Tada dodajte tajnu `CRON_SECRET` i na besplatnom servisu (npr. cron-job.org) svakih 10 minuta pozivajte `https://VAŠA-ADRESA/api/cron?key=CRON_SECRET`.

## Prije objave provjeriti
- Adresa salona je upisana (Ivana Zajca II-2, Široki Brijeg), a karta pokazuje točne koordinate kuće (43.3751761, 17.6075204, ista kuća kao Elbas Apartman). Ako se lokacija ikad promijeni, u Postavkama upišite koordinate iz Google karata u polje „Lokacija na karti”.
- Radi li Barbara nedjeljom (zadano: ne).
- Kratki opisi usluga Henna, Classic i Nadusnice (upisani su prijedlozi).
- Rok otkazivanja 24 h, najranije 2 h i najkasnije 60 dana unaprijed.
- Smiju li klijentice odabrati više usluga zaredom (zadano: da).
- Fotografija za „O meni” i radovi za galeriju (Postavke → Fotografije).

## Lokalni razvoj

```bash
npm install
cp .env.example .env   # pa popunite i učitajte varijable
npm start              # http://localhost:3000
npm test
```

Tehnologija: Node.js (Express), Turso (libSQL/SQLite), Nodemailer; sučelje je obični HTML/CSS/JS bez build koraka.
