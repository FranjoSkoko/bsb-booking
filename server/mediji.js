// Mediji: velike snimke (videi, slike) idu s mobitela ravno u Vercel Blob spremište "bsb-mediji",
// u originalnoj kvaliteti. Server samo izdaje privremeni ključ za učitavanje i pokazuje popis.
// Sama datoteka nikad ne prolazi kroz server (Vercel funkcija prima najviše 4,5 MB).
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { list, del } from '@vercel/blob';

const MAX_BYTES = 200 * 1024 ** 3; // 200 GB po datoteci, praktički bez ograničenja
const TOKEN_HOURS = 24;
const FOLDERS = ['ucitano', 'gotovo', 'videi', 'slike'];

export const blobConfigured = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

// Ime datoteke bez dijakritika i čudnih znakova, da link radi svugdje
export function safeName(name) {
  const clean = String(name || 'datoteka')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_').replace(/^[_.]+|_+$/g, '');
  return (clean || 'datoteka').slice(0, 120);
}

const okPath = (p) => typeof p === 'string' && /^(ucitano|gotovo)\/[A-Za-z0-9._\/-]{1,200}$/.test(p) && !p.includes('..');

export function registerMediji(admin, { wrap }) {
  admin.use('/mediji', (req, res, next) => {
    if (!blobConfigured()) return res.status(503).json({ error: 'Spremište za medije nije povezano (BLOB_READ_WRITE_TOKEN).' });
    next();
  });

  // Ključ vrijedi 24 sata i samo za jednu putanju; isti ključ se može tražiti ponovno za nastavak prekinutog učitavanja
  admin.post('/mediji/kljuc', wrap(async (req, res) => {
    const { pathname } = req.body || {};
    if (!okPath(pathname)) return res.status(400).json({ error: 'Neispravno ime datoteke.' });
    const token = await generateClientTokenFromReadWriteToken({
      token: process.env.BLOB_READ_WRITE_TOKEN,
      pathname,
      maximumSizeInBytes: MAX_BYTES,
      allowedContentTypes: ['video/*', 'image/*', 'audio/*', 'application/octet-stream'],
      addRandomSuffix: false,
      allowOverwrite: false,
      validUntil: Date.now() + TOKEN_HOURS * 3600_000,
    });
    res.json({ token });
  }));

  admin.get('/mediji', wrap(async (req, res) => {
    const files = [];
    let cursor;
    do {
      const page = await list({ limit: 1000, cursor });
      files.push(...page.blobs);
      cursor = page.hasMore ? page.cursor : null;
    } while (cursor && files.length < 5000);
    files.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
    res.json({
      files: files.map((b) => ({
        pathname: b.pathname,
        folder: FOLDERS.includes(b.pathname.split('/')[0]) ? b.pathname.split('/')[0] : 'ostalo',
        name: b.pathname.split('/').pop(),
        size: b.size,
        uploadedAt: b.uploadedAt,
        url: b.url,
        downloadUrl: b.downloadUrl || `${b.url}?download=1`,
      })),
      totalBytes: files.reduce((s, b) => s + b.size, 0),
    });
  }));

  admin.post('/mediji/obrisi', wrap(async (req, res) => {
    const { url } = req.body || {};
    if (typeof url !== 'string' || !/^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\//.test(url)) {
      return res.status(400).json({ error: 'Neispravan link.' });
    }
    await del(url);
    res.json({ ok: true });
  }));
}
