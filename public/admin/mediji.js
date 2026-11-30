// Učitavanje velikih videa i slika ravno u Vercel Blob (multipart), s nastavkom nakon prekida.
import { createMultipartUpload, uploadPart, completeMultipartUpload, put } from '/admin/vendor/blob-client.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MB = 1024 ** 2;
const PARALLEL = 3;
const SMALL = 8 * MB; // manje od ovoga ide jednim zahtjevom
const STORE_KEY = 'bsb-mediji-nedovrseno';

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

function size(b) {
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toLocaleString('hr-HR', { maximumFractionDigits: 2 })} GB`;
  if (b >= MB) return `${(b / MB).toLocaleString('hr-HR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(b / 1024))} kB`;
}
function duration(sec) {
  if (!isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return 'manje od minute';
  const m = Math.round(sec / 60);
  if (m < 60) return `još oko ${m} min`;
  return `još oko ${Math.floor(m / 60)} h ${m % 60} min`;
}
const date = (d) => {
  const x = new Date(d);
  return `${x.getDate()}. ${x.getMonth() + 1}. ${x.getFullYear()}. u ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
};

async function api(url, body) {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { location.href = '/admin'; throw new Error('Prijavite se ponovno.'); }
  if (!res.ok) throw new Error(data.error || 'Greška na serveru.');
  return data;
}

// Ime bez dijakritika, isto kao na serveru
function safeName(name) {
  const clean = String(name || 'datoteka')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_').replace(/^[_.]+|_+$/g, '');
  return (clean || 'datoteka').slice(0, 120);
}

const TYPES = { mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/x-m4v', hevc: 'video/mp4', heic: 'image/heic', heif: 'image/heif', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', dng: 'image/x-adobe-dng', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' };
function contentType(file) {
  if (/^(video|image|audio)\//.test(file.type)) return file.type;
  return TYPES[file.name.split('.').pop().toLowerCase()] || 'application/octet-stream';
}

// ---------- nedovršena učitavanja (za nastavak) ----------
const fileKey = (f) => `${f.name}|${f.size}|${f.lastModified}`;
function loadPending() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
}
function savePending(all) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch { /* privatni način rada */ }
}
function setPending(key, val) {
  const all = loadPending();
  if (val) all[key] = val; else delete all[key];
  savePending(all);
  renderResume();
}

const running = new Set();
function renderResume() {
  const all = loadPending();
  const items = Object.entries(all).filter(([k]) => !running.has(k));
  $('#resume').innerHTML = items.map(([k, p]) => {
    const pct = Math.floor((Object.keys(p.parts).length / p.total) * 100);
    return `<div class="m-resume" data-key="${esc(k)}">
      <div class="name">Nedovršeno: <strong>${esc(p.name)}</strong> (${size(p.size)}, ${pct} %)</div>
      <div class="muted small">Za nastavak izaberite isti video gumbom gore.</div>
      <div class="actions" style="margin-top:8px"><button class="btn btn-small btn-outline" data-forget>Odustani od ovog</button></div>
    </div>`;
  }).join('');
}
$('#resume').addEventListener('click', (e) => {
  const box = e.target.closest('[data-key]');
  if (box && e.target.closest('[data-forget]')) setPending(box.dataset.key, null);
});

// ---------- ekran upaljen dok traje učitavanje ----------
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock && running.size) wakeLock = await navigator.wakeLock.request('screen'); wakeLock?.addEventListener('release', () => { wakeLock = null; }); } catch { /* nije podržano */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
window.addEventListener('beforeunload', (e) => { if (running.size) { e.preventDefault(); e.returnValue = ''; } });

// ---------- učitavanje ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitOnline = () => (navigator.onLine ? Promise.resolve() : new Promise((r) => window.addEventListener('online', r, { once: true })));

async function getToken(pathname) {
  return (await api('/api/admin/mediji/kljuc', { pathname })).token;
}

function pathFor(file) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `ucitano/${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}_${safeName(file.name)}`;
}

function partSizeFor(bytes) {
  // najviše ~9000 dijelova, najmanje 8 MB po dijelu
  return Math.max(8 * MB, Math.ceil(bytes / 9000 / MB) * MB);
}

function jobBox(file) {
  const el = document.createElement('div');
  el.className = 'm-job';
  el.innerHTML = `<div class="name">${esc(file.name)}</div>
    <div class="meta">${size(file.size)} · priprema…</div>
    <div class="m-bar"><i></i></div>
    <div class="actions"><button class="btn btn-small btn-outline" data-stop>Zaustavi</button></div>`;
  $('#queue').prepend(el);
  return el;
}

async function uploadFile(file) {
  const key = fileKey(file);
  if (running.has(key)) return toast('Ova datoteka se već učitava.');
  running.add(key);
  renderResume();
  keepAwake();
  const box = jobBox(file);
  const meta = $('.meta', box);
  const bar = $('.m-bar i', box);
  const ctrl = new AbortController();
  $('[data-stop]', box).addEventListener('click', () => ctrl.abort());
  const type = contentType(file);
  const started = Date.now();

  const show = (done, extra = '') => {
    const pct = file.size ? Math.min(100, (done / file.size) * 100) : 100;
    bar.style.width = `${pct}%`;
    const secs = (Date.now() - started) / 1000;
    const speed = sessionBytes / Math.max(secs, 1);
    const left = speed > 0 ? (file.size - done) / speed : Infinity;
    meta.textContent = `${size(done)} od ${size(file.size)} · ${Math.floor(pct)} %${secs > 5 && speed ? ` · ${size(speed)}/s · ${duration(left)}` : ''}${extra}`;
  };
  let sessionBytes = 0;

  try {
    let result;
    if (file.size < SMALL) {
      const pathname = pathFor(file);
      const token = await getToken(pathname);
      result = await put(pathname, file, {
        access: 'public', token, contentType: type, abortSignal: ctrl.signal,
        onUploadProgress: ({ loaded }) => { sessionBytes = loaded; show(loaded); },
      });
    } else {
      let p = loadPending()[key];
      if (p) toast('Nastavljam gdje je stalo.');
      let token;
      if (!p) {
        const pathname = pathFor(file);
        token = await getToken(pathname);
        const partSize = partSizeFor(file.size);
        const { key: blobKey, uploadId } = await createMultipartUpload(pathname, { access: 'public', token, contentType: type, abortSignal: ctrl.signal });
        p = { name: file.name, size: file.size, pathname, key: blobKey, uploadId, partSize, total: Math.ceil(file.size / partSize), parts: {}, startedAt: Date.now() };
        setPending(key, p);
      } else {
        token = await getToken(p.pathname);
      }
      let tokenAt = Date.now();

      const inflight = new Map();
      const doneBytes = () => Object.keys(p.parts).reduce((s, n) => s + Math.min(p.partSize, file.size - (n - 1) * p.partSize), 0);
      let base = doneBytes();
      const refresh = () => show(base + [...inflight.values()].reduce((a, b) => a + b, 0));
      refresh();

      const todo = [];
      for (let n = 1; n <= p.total; n++) if (!p.parts[n]) todo.push(n);

      const worker = async () => {
        while (todo.length) {
          const n = todo.shift();
          const start = (n - 1) * p.partSize;
          const chunk = file.slice(start, Math.min(start + p.partSize, file.size));
          for (let attempt = 1; ; attempt++) {
            if (ctrl.signal.aborted) throw new DOMException('Zaustavljeno', 'AbortError');
            await waitOnline();
            // ključ vrijedi 24 h; obnovi ga nakon 20 h
            if (Date.now() - tokenAt > 20 * 3600_000) { token = await getToken(p.pathname); tokenAt = Date.now(); }
            try {
              let last = 0;
              const part = await uploadPart(p.pathname, chunk, {
                access: 'public', token, key: p.key, uploadId: p.uploadId, partNumber: n, contentType: type, abortSignal: ctrl.signal,
                onUploadProgress: ({ loaded }) => { sessionBytes += loaded - last; last = loaded; inflight.set(n, loaded); refresh(); },
              });
              inflight.delete(n);
              p.parts[n] = part.etag;
              base += chunk.size;
              setPending(key, p);
              refresh();
              break;
            } catch (err) {
              inflight.delete(n);
              if (ctrl.signal.aborted || err.name === 'AbortError') throw err;
              if (attempt >= 12 && navigator.onLine) throw err;
              if (/token|expired|forbidden|401|403/i.test(err.message || '')) { try { token = await getToken(p.pathname); tokenAt = Date.now(); } catch { /* pokušaj opet */ } }
              const wait = Math.min(60, 2 ** Math.min(attempt, 6));
              show(base, ` · prekid veze, novi pokušaj za ${wait} s`);
              await sleep(wait * 1000);
            }
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length || 1) }, worker));

      meta.textContent = 'Spajam dijelove…';
      const parts = Object.entries(p.parts).map(([n, etag]) => ({ partNumber: Number(n), etag })).sort((a, b) => a.partNumber - b.partNumber);
      for (let attempt = 1; ; attempt++) {
        try {
          result = await completeMultipartUpload(p.pathname, parts, { access: 'public', token, key: p.key, uploadId: p.uploadId, contentType: type });
          break;
        } catch (err) {
          if (attempt >= 5) throw err;
          await waitOnline();
          token = await getToken(p.pathname);
          await sleep(3000 * attempt);
        }
      }
      setPending(key, null);
    }

    box.classList.add('done');
    bar.style.width = '100%';
    meta.textContent = `${size(file.size)} · učitano`;
    const dl = result.downloadUrl || `${result.url}?download=1`;
    $('.actions', box).innerHTML = `<a class="btn btn-small" href="${esc(dl)}">Preuzmi</a>
      <button class="btn btn-small btn-outline" data-copy="${esc(dl)}">Kopiraj link</button>`;
    loadFiles();
  } catch (err) {
    box.classList.add('err');
    const stopped = err.name === 'AbortError' || ctrl.signal.aborted;
    meta.textContent = stopped
      ? 'Zaustavljeno. Izaberite isti video za nastavak.'
      : `Nije uspjelo: ${err.message || err}. Izaberite isti video za nastavak.`;
    $('.actions', box).innerHTML = '';
  } finally {
    running.delete(key);
    renderResume();
    if (!running.size && wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
}

// Datoteke idu jedna za drugom, da jedna velika ne uspori sve
let chain = Promise.resolve();
$('#file').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  for (const f of files) chain = chain.then(() => uploadFile(f));
});

document.addEventListener('click', async (e) => {
  const c = e.target.closest('[data-copy]');
  if (c) {
    try { await navigator.clipboard.writeText(c.dataset.copy); toast('Link kopiran.'); } catch { prompt('Kopirajte link:', c.dataset.copy); }
  }
  const s = e.target.closest('[data-share]');
  if (s) {
    try { await navigator.share({ title: s.dataset.name, url: s.dataset.share }); } catch { /* odustala */ }
  }
});

// ---------- popis ----------
let files = [];
let filter = 'sve';
const LABEL = { ucitano: 'Za montažu', gotovo: 'Gotovo', videi: 'Videi', slike: 'Slike', ostalo: 'Ostalo' };

function renderFiles() {
  const shown = files.filter((f) => filter === 'sve' || (filter === 'ostalo' ? !['ucitano', 'gotovo'].includes(f.folder) : f.folder === filter));
  $('#files').innerHTML = shown.length ? shown.map((f) => `
    <div class="m-file">
      <div class="name"><span class="tag">${LABEL[f.folder] || f.folder}</span><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name)}</a></div>
      <div class="meta">${size(f.size)} · ${date(f.uploadedAt)}</div>
      <div class="actions">
        <a class="btn btn-small" href="${esc(f.downloadUrl)}">Preuzmi</a>
        <button class="btn btn-small btn-outline" data-copy="${esc(f.downloadUrl)}">Kopiraj link</button>
        ${navigator.share ? `<button class="btn btn-small btn-outline" data-share="${esc(f.downloadUrl)}" data-name="${esc(f.name)}">Pošalji</button>` : ''}
        <button class="btn btn-small btn-danger" data-del="${esc(f.url)}" data-name="${esc(f.name)}">Obriši</button>
      </div>
    </div>`).join('') : '<p class="muted">Ovdje još nema ničega.</p>';
}

async function loadFiles() {
  try {
    const data = await api('/api/admin/mediji');
    files = data.files;
    $('#total').textContent = `${files.length} datoteka · ukupno ${size(data.totalBytes)}`;
    renderFiles();
  } catch (err) {
    $('#files').innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }
}

$('#files').addEventListener('click', async (e) => {
  const d = e.target.closest('[data-del]');
  if (!d) return;
  if (!confirm(`Trajno obrisati "${d.dataset.name}"? Link više neće raditi.`)) return;
  try {
    await api('/api/admin/mediji/obrisi', { url: d.dataset.del });
    toast('Obrisano.');
    loadFiles();
  } catch (err) { toast(err.message); }
});
$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]');
  if (!b) return;
  filter = b.dataset.f;
  document.querySelectorAll('#filters button').forEach((x) => x.classList.toggle('active', x === b));
  renderFiles();
});
$('#refresh').addEventListener('click', loadFiles);

// ---------- start ----------
(async () => {
  const me = await fetch('/api/admin/me').then((r) => r.json()).catch(() => ({}));
  if (!me.admin) { $('#need-login').hidden = false; return; }
  $('#page').hidden = false;
  renderResume();
  loadFiles();
})();
