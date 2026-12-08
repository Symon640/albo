// ============================================================
// ALBO - l'app (funziona uguale su PC e su Android)
// ============================================================
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const cfg = window.ALBO_CONFIG || {};
const $ = (s, el = document) => el.querySelector(s);
const ITEM_COLS = 'id,url,title,description,note,author,source,image_url,image_path,category_id,category_locked,topics,recipe,ocr_text,status,status_note,created_at';
const BUCKET = 'anteprime';

const SOURCE_LABEL = {
  instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook',
  x: 'X', pinterest: 'Pinterest', web: 'Web', nota: 'Nota', immagine: 'Immagine',
};
const IS_PC = !matchMedia('(pointer: coarse)').matches; // sul PC la lettura del testo parte da sola

// Categorie di partenza (le puoi rinominare, unire o eliminare).
const DEFAULT_CATEGORIES = [
  { name: 'Intelligenza Artificiale', keywords: ['ia', 'ai', 'intelligenza artificiale', 'chatgpt', 'claude', 'gemini', 'openai', 'anthropic', 'llm', 'prompt', 'copilot', 'midjourney', 'agenti', 'automazione'] },
  { name: 'Ricette', keywords: ['ricetta', 'ricette', 'ingredienti', 'recipe', 'cucina', 'forno', 'impasto', 'pasta', 'dolce', 'torta', 'biscotti', 'sugo', 'cottura', 'food', 'cooking'] },
  { name: 'Fitness', keywords: ['fitness', 'allenamento', 'workout', 'palestra', 'gym', 'esercizi', 'addominali', 'muscoli', 'cardio', 'corsa', 'yoga', 'stretching'] },
  { name: 'Viaggi', keywords: ['viaggio', 'viaggi', 'travel', 'vacanza', 'volo', 'hotel', 'itinerario', 'spiaggia', 'montagna', 'città', 'visitare'] },
  { name: 'Tecnologia', keywords: ['tecnologia', 'tech', 'smartphone', 'computer', 'app', 'software', 'gadget', 'android', 'iphone', 'programmazione', 'coding'] },
  { name: 'Lavoro e Produttività', keywords: ['lavoro', 'produttività', 'carriera', 'business', 'marketing', 'excel', 'notion', 'organizzazione', 'colloquio', 'cv'] },
  { name: 'Salute e Benessere', keywords: ['salute', 'benessere', 'dieta', 'nutrizione', 'sonno', 'meditazione', 'mindfulness', 'psicologia'] },
  { name: 'Casa e Arredamento', keywords: ['casa', 'arredamento', 'interior', 'design', 'diy', 'fai da te', 'pulizia', 'organizzare', 'giardino', 'piante'] },
  { name: 'Moda', keywords: ['moda', 'outfit', 'fashion', 'vestiti', 'scarpe', 'stile', 'look'] },
  { name: 'Finanza Personale', keywords: ['soldi', 'risparmio', 'investimenti', 'finanza', 'budget', 'tasse', 'pensione'] },
];

const state = {
  sb: null,
  user: null,
  all: [],          // tutti i contenuti (per conteggi e filtri)
  results: null,    // risultati della ricerca (null = nessuna ricerca)
  categories: [],
  filterCat: null,  // null = tutte, 'none' = senza categoria, altrimenti id
  filterSource: '',
  query: '',
  signed: new Map(), // anteprima -> indirizzo temporaneo
};

// ---------- utilità ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function show(view) {
  for (const v of ['setup', 'login', 'share', 'main']) $('#view-' + v).hidden = v !== view;
}

let toastTimer;
function toast(msg, ms = 3000) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

export function extractUrl(text) {
  if (!text) return null;
  const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,;!?]+$/, '') : null;
}

export function cleanUrl(u) {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) {
      if (/^(utm_|igsh|igshid$|si$|fbclid$|_r$|_t$|is_from_webapp$|sender_device$|share_|ref$|ref_src$)/i.test(k)) x.searchParams.delete(k);
    }
    x.hash = '';
    return x.href;
  } catch { return u; }
}

export function detectSource(url) {
  if (!url) return 'nota';
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return 'web'; }
  if (/(^|\.)instagram\.com$|(^|\.)instagr\.am$/.test(host)) return 'instagram';
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(host)) return 'youtube';
  if (/(^|\.)facebook\.com$|(^|\.)fb\.watch$/.test(host)) return 'facebook';
  if (/(^|\.)x\.com$|(^|\.)twitter\.com$/.test(host)) return 'x';
  if (/(^|\.)pinterest\.[a-z.]+$|(^|\.)pin\.it$/.test(host)) return 'pinterest';
  return 'web';
}

const fmtDate = (d) => new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const isRecipeCat = (id) => (state.categories.find((c) => c.id === id)?.name || '').toLowerCase().trim() === 'ricette';
// Icone (disegnate a linee, stile Lucide)
const ICONS = {
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  camera: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/>',
  music: '<path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/>',
  play: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  pin: '<path d="M12 17v5M5 17h14l-2-4V6a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v7z"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  chef: '<path d="M6 13.9A4 4 0 0 1 7 6a5 5 0 0 1 10 0 4 4 0 0 1 1 7.9V20H6z"/><path d="M6 17h12"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8M7 21v-7h10v7"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 9h10M7 13h10M7 17h6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const SOURCE_ICON = { instagram: 'camera', tiktok: 'music', youtube: 'play', facebook: 'globe', x: 'hash', pinterest: 'pin', web: 'globe', nota: 'note', immagine: 'image' };

// Ogni categoria ha una tinta stabile, ricavata dal nome (uguale su tutti i dispositivi).
const HUES = [12, 32, 45, 150, 172, 195, 215, 240, 265, 300, 330, 95];
const FIXED_HUES = { ricette: 150, 'intelligenza artificiale': 255, fitness: 12, viaggi: 195, tecnologia: 215, moda: 330 };
export function catHue(name) {
  const k = (name || '').toLowerCase().trim();
  if (k in FIXED_HUES) return FIXED_HUES[k];
  let h = 0;
  for (const ch of k) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

const catName = (id) => state.categories.find((c) => c.id === id)?.name || 'Senza categoria';

// ---------- dati ----------

async function loadCategories() {
  const { data, error } = await state.sb.from('categories').select('id,name,keywords').order('name');
  if (error) throw error;
  state.categories = data;
}

async function loadItems() {
  const { data, error } = await state.sb.from('items').select(ITEM_COLS).order('created_at', { ascending: false }).limit(1000);
  if (error) throw error;
  state.all = data;
}

async function runSearch() {
  if (!state.query.trim()) { state.results = null; return; }
  const { data, error } = await state.sb
    .rpc('search_items', {
      q: state.query.trim(),
      cat: state.filterCat && state.filterCat !== 'none' ? state.filterCat : null,
      src: state.filterSource || null,
      uncategorized: state.filterCat === 'none',
    })
    .select(ITEM_COLS);
  if (error) { toast('Errore nella ricerca: ' + error.message); return; }
  state.results = data;
}

async function ensureDefaultCategories() {
  if (state.categories.length || state.all.length) return;
  const { error } = await state.sb.from('categories').insert(DEFAULT_CATEGORIES);
  if (error) console.warn(error);
  await loadCategories();
}

async function refresh({ search = true } = {}) {
  try {
    await Promise.all([loadCategories(), loadItems()]);
    if (search) await runSearch();
    render();
    runOcrQueue();
  } catch (e) {
    toast('Impossibile caricare i dati: ' + (e.message || e));
  }
}

async function signImages(items) {
  const now = Date.now();
  const paths = items.map((i) => i.image_path).filter((p) => p && !(state.signed.get(p)?.exp > now));
  if (!paths.length) return;
  const { data } = await state.sb.storage.from(BUCKET).createSignedUrls([...new Set(paths)], 3600);
  for (const d of data || []) if (d.signedUrl) state.signed.set(d.path, { url: d.signedUrl, exp: now + 50 * 60 * 1000 });
}

const imgFor = (i) => (i.image_path && state.signed.get(i.image_path)?.url) || i.image_url || null;

async function processItem(id, opts = {}) {
  const { data, error } = await state.sb.functions.invoke('process-item', { body: { id, ...opts } });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data; // { item, category }
}

// Salva un nuovo contenuto (da "Condividi" o da "Aggiungi").
async function saveNew({ url, note }) {
  url = url ? cleanUrl(url.trim()) : null;
  note = note?.trim() || null;
  if (url) {
    const { data: found } = await state.sb.from('items').select(ITEM_COLS).eq('url', url).limit(1);
    if (found?.length) return { item: found[0], existing: true };
  }
  const { data, error } = await state.sb.from('items')
    .insert({ url, note, source: detectSource(url), title: url ? null : (note || '').split('\n')[0].slice(0, 90) })
    .select(ITEM_COLS).single();
  if (error) throw error;
  try {
    const res = await processItem(data.id);
    return { item: res.item || data, category: res.category };
  } catch (e) {
    return { item: data, warning: 'Salvato, ma l\'analisi non è riuscita (' + (e.message || e) + '). Puoi riprovare dalla scheda.' };
  }
}

// ---------- immagini salvate da te (screenshot, foto) ----------

async function compressImage(file) {
  const bmp = await createImageBitmap(file);
  const sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
}

async function saveImage(file, note) {
  let blob;
  try { blob = await compressImage(file); } catch { throw new Error('formato immagine non supportato'); }
  note = note?.trim() || null;
  const { data: item, error } = await state.sb.from('items')
    .insert({ source: 'immagine', note, title: note ? note.split('\n')[0].slice(0, 90) : null, status: 'pronto' })
    .select(ITEM_COLS).single();
  if (error) throw error;
  const path = `${state.user.id}/${item.id}`;
  const up = await state.sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (up.error) { await state.sb.from('items').delete().eq('id', item.id); throw up.error; }
  await state.sb.from('items').update({ image_path: path }).eq('id', item.id);
  item.image_path = path;
  let category = null;
  if (note) {
    try { const r = await processItem(item.id, { recat: true }); category = r.category; Object.assign(item, r.item || {}); } catch { /* resta senza categoria */ }
  }
  return { item, category };
}

// ---------- lettura del testo nelle immagini (gira sul dispositivo, gratis) ----------

let ocrWorkerPromise = null;
function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = import('https://cdn.jsdelivr.net/npm/tesseract.js@5/+esm')
      .then(({ createWorker }) => createWorker(['ita', 'eng']))
      .catch((e) => { ocrWorkerPromise = null; throw e; });
  }
  return ocrWorkerPromise;
}

// Prepara 3 versioni dell'immagine: originale, solo testo chiaro, solo testo giallo.
function ocrVariant(bmp, mode) {
  const c = document.createElement('canvas');
  const sc = Math.max(1, 1200 / Math.max(bmp.width, bmp.height));
  c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0, c.width, c.height);
  if (mode === 'orig') return c;
  const d = x.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  for (let k = 0; k < p.length; k += 4) {
    const r = p[k], g = p[k + 1], b = p[k + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const on = mode === 'chiaro' ? l > 200 && Math.max(r, g, b) - Math.min(r, g, b) < 60 : r > 180 && g > 160 && b < 110;
    p[k] = p[k + 1] = p[k + 2] = on ? 0 : 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}

// Tiene solo le parole lette con sicurezza (scarta la "spazzatura" delle foto senza testo).
function ocrLines(data) {
  const len = (w) => w.text.replace(/[^\p{L}\p{N}]/gu, '').length;
  // parole sicure; numeri e lettere singole ("2 uova", "125 g") solo se lette con molta sicurezza
  const ok = (w) => (w.confidence >= 75 && len(w) >= 2) || (w.confidence >= 85 && len(w) === 1);
  return (data.lines || [])
    .map((ln) => ln.words.filter(ok))
    .filter((ws) => ws.some((w) => len(w) >= 2)) // una riga di sole lettere sparse è rumore
    .map((ws) => ws.map((w) => w.text).join(' '));
}

export function mergeOcr(passes) {
  const count = (ls) => ls.join(' ').split(' ').filter(Boolean).length;
  const best = passes.reduce((a, b) => (count(b) > count(a) ? b : a), []);
  const seen = new Set(best.join(' ').toLowerCase().split(' '));
  const extra = [];
  for (const w of passes.flat().join(' ').split(' ')) {
    const k = w.toLowerCase();
    if (w && !seen.has(k)) { seen.add(k); extra.push(w); }
  }
  const text = [...best, extra.join(' ')].filter(Boolean).join('\n').slice(0, 3000);
  return text.replace(/\s/g, '').length < 4 ? '' : text; // 1-2 lettere sparse = rumore della foto

}

async function readImageText(blob) {
  const worker = await getOcrWorker();
  const bmp = await createImageBitmap(blob);
  const passes = [];
  for (const mode of ['orig', 'chiaro', 'giallo']) {
    const { data } = await worker.recognize(ocrVariant(bmp, mode));
    passes.push(ocrLines(data));
  }
  return mergeOcr(passes);
}

async function ocrItem(item) {
  const { data: blob, error } = await state.sb.storage.from(BUCKET).download(item.image_path);
  if (error) throw error;
  const text = await readImageText(blob);
  const { error: e2 } = await state.sb.from('items').update({ ocr_text: text }).eq('id', item.id);
  if (e2) throw e2;
  item.ocr_text = text;
  // Con il testo nuovo la categoria (e l'eventuale ricetta) possono migliorare.
  if (text.length >= 8 && (!item.category_id || item.source === 'immagine' || !item.description)) {
    try { await processItem(item.id, { recat: true }); } catch { /* */ }
  }
  return text;
}

// Sul PC: legge una alla volta le anteprime non ancora lette, mentre Albo è aperto.
let ocrRunning = false;
const ocrFailed = new Set();
async function runOcrQueue() {
  if (!IS_PC || ocrRunning || !state.user) return;
  const todo = () => state.all.filter((i) => i.image_path && i.ocr_text == null && !ocrFailed.has(i.id));
  if (!todo().length) return;
  ocrRunning = true;
  let done = 0;
  try {
    for (let next = todo()[0]; next; next = todo()[0]) {
      $('#ocr-info').textContent = `Leggo il testo nelle immagini… (${todo().length} da fare)`;
      $('#ocr-info').hidden = false;
      try { await ocrItem(next); done++; } catch (e) { console.warn('OCR', e); ocrFailed.add(next.id); }
    }
  } finally {
    ocrRunning = false;
    $('#ocr-info').hidden = true;
    if (done) refresh();
  }
}

// ---------- disegno della pagina ----------

function visibleItems() {
  if (state.results) return state.results;
  return state.all.filter((i) =>
    (state.filterCat === null || (state.filterCat === 'none' ? !i.category_id : i.category_id === state.filterCat)) &&
    (!state.filterSource || i.source === state.filterSource));
}

function render() {
  // chip delle categorie con conteggi e colore
  const counts = new Map();
  let none = 0;
  for (const i of state.all) i.category_id ? counts.set(i.category_id, (counts.get(i.category_id) || 0) + 1) : none++;
  const chip = (id, label, n, hue, extra = '') =>
    `<button class="chip ${extra} ${state.filterCat === id ? 'active' : ''}" data-cat="${id ?? ''}" style="--hue:${hue}" aria-pressed="${state.filterCat === id}">` +
    `${extra === 'all' ? '' : '<span class="dot"></span>'}${esc(label)}<span class="count">${n}</span></button>`;
  $('#cat-chips').innerHTML =
    chip(null, 'Tutte', state.all.length, 0, 'all') +
    state.categories.map((c) => chip(c.id, c.name, counts.get(c.id) || 0, catHue(c.name))).join('') +
    (none ? chip('none', 'Senza categoria', none, 220) : '');

  const items = visibleItems();
  $('#list-info').textContent = state.results ? `${items.length} risultat${items.length === 1 ? 'o' : 'i'} per “${state.query.trim()}”` : '';
  $('#list').innerHTML = items.length ? items.map(cardHtml).join('') : emptyHtml();
  signImages(items).then(() => {
    for (const el of document.querySelectorAll('#list .card')) {
      const it = items.find((x) => x.id === el.dataset.id);
      const img = el.querySelector('img');
      const src = it && imgFor(it);
      if (img && src && img.getAttribute('src') !== src) img.src = src;
    }
  });
}

function emptyHtml() {
  const filtered = state.results || state.filterCat !== null || state.filterSource;
  return `<div class="empty-state">
    <div class="stack" aria-hidden="true"><span></span><span></span><span></span></div>
    <h3>${filtered ? 'Nessun risultato' : 'Il tuo Albo è pronto'}</h3>
    <p class="muted">${filtered
      ? 'Prova con un’altra parola o togli i filtri.'
      : 'Salva un post dal menu Condividi del telefono, oppure aggiungi un link, una nota o un’immagine.'}</p>
  </div>`;
}

const catPill = (id, name) => {
  const n = name || catName(id);
  return id || name ? `<span class="pill" style="--hue:${catHue(n)}">${esc(n)}</span>` : '<span class="pill none">Senza categoria</span>';
};
const srcBadge = (s) => `<span class="src-badge">${icon(SOURCE_ICON[s] || 'globe')}<span class="label">${esc(SOURCE_LABEL[s] || s)}</span></span>`;
const titleOf = (i) => i.title || i.url || (i.source === 'immagine' ? 'Immagine' : 'Senza titolo');

function cardHtml(i) {
  const src = imgFor(i);
  const pending = i.status === 'in_attesa';
  const hue = i.category_id ? catHue(catName(i.category_id)) : 220;
  const foot = `<div class="card-foot">${pending ? '<em>Analisi in corso…</em>' : `<span>${esc(i.author || '')}</span>`}<span>${fmtDate(i.created_at)}</span></div>`;
  const recipe = i.recipe ? `<span class="recipe-flag">${icon('chef')}Ricetta</span>` : '';
  if (!src) {
    // senza immagine: foglietto colorato con l'inizio del testo
    // il testo sotto il titolo, senza ripetere la prima riga se è uguale al titolo
    let text = i.note || i.description || '';
    if (i.title && text.trim().startsWith(i.title.trim())) text = text.trim().slice(i.title.trim().length).trim();
    return `<article class="card note-card" data-id="${i.id}" tabindex="0" style="--hue:${hue}">
      <div class="card-body">
        <span class="src-inline">${icon(SOURCE_ICON[i.source] || 'globe')}${esc(SOURCE_LABEL[i.source] || i.source)}</span>
        <h3>${esc(titleOf(i))}</h3>
        ${text ? `<p class="note-text">${esc(text)}</p>` : ''}
        <div class="row" style="margin:6px 0 10px">${catPill(i.category_id)}${i.recipe ? '<span class="pill" style="--hue:150">Ricetta</span>' : ''}</div>
        ${foot}
      </div>
    </article>`;
  }
  return `<article class="card" data-id="${i.id}" tabindex="0" style="--hue:${hue}">
    <div class="thumb"><img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('empty');this.outerHTML='${icon(SOURCE_ICON[i.source] || 'globe').replace(/"/g, '&quot;')}'">${srcBadge(i.source)}${recipe}</div>
    <div class="card-body">
      ${catPill(i.category_id)}
      <h3>${esc(titleOf(i))}</h3>
      ${foot}
    </div>
  </article>`;
}

function smallCardHtml(i, category) {
  const src = imgFor(i);
  return `<div class="mini">
    ${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    <div><strong>${esc(titleOf(i))}</strong>
    <div class="row" style="margin:6px 0 0">${catPill(i.category_id, category)}</div></div>
  </div>`;
}

// ---------- scheda di un contenuto ----------

function findItem(id) {
  return state.all.find((x) => x.id === id) || state.results?.find((x) => x.id === id);
}

function recipeHtml(i) {
  const r = i.recipe;
  if (!r) return '';
  const info = [
    r.porzioni && ['Porzioni', r.porzioni],
    r.tempo_preparazione && ['Preparazione', r.tempo_preparazione],
    r.tempo_cottura && ['Cottura', r.tempo_cottura],
    r.tempo_totale && ['Totale', r.tempo_totale],
  ].filter(Boolean);
  return `<section class="recipe-box">
    <h3>${esc(r.nome || 'Ricetta')}</h3>
    ${info.length ? `<div class="recipe-info">${info.map(([k, v]) => `<span><b>${esc(k)}</b>${esc(v)}</span>`).join('')}</div>` : ''}
    ${r.ingredienti?.length ? `<h4>Ingredienti</h4><ul class="ingredients">${r.ingredienti.map((x) => `<li><label><input type="checkbox"> <span>${esc(x)}</span></label></li>`).join('')}</ul>` : ''}
    ${r.passaggi?.length ? `<h4>Procedimento</h4><ol class="steps">${r.passaggi.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
    <p class="muted small">${r.fonte === 'sito' ? 'Ricetta letta dal sito.' : 'Ricetta estratta dal testo con l’IA: controlla le quantità.'}</p>
  </section>`;
}

async function openItem(id) {
  const i = findItem(id);
  if (!i) return;
  await signImages([i]);
  const src = imgFor(i);
  const hue = i.category_id ? catHue(catName(i.category_id)) : 220;
  const opts = ['<option value="">Senza categoria</option>']
    .concat(state.categories.map((c) => `<option value="${c.id}" ${c.id === i.category_id ? 'selected' : ''}>${esc(c.name)}</option>`)).join('');
  const topics = (i.topics || '').split(',').map((t) => t.trim()).filter(Boolean);
  $('#item-body').innerHTML = `
    <div class="dlg-head">
      <span class="pill" style="--hue:${hue}">${esc(SOURCE_LABEL[i.source] || i.source)}</span>
      <button class="icon-btn" data-close type="button" aria-label="Chiudi">${icon('x')}</button>
    </div>
    ${src ? `<div class="detail-hero" style="--hue:${hue}"><img src="${esc(src)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></div>` : ''}
    <h2 class="detail-title">${esc(titleOf(i))}</h2>
    <div class="detail-meta">${catPill(i.category_id)}${i.author ? `<span>${esc(i.author)}</span>·` : ''}<span>salvato il ${fmtDate(i.created_at)}</span></div>
    ${i.status_note ? `<p class="warn">${esc(i.status_note)}</p>` : ''}
    ${i.url ? `<a class="btn primary block" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${icon('external')}Apri l'originale</a>` : ''}
    ${recipeHtml(i)}
    ${i.description ? `<div class="section"><h4>Didascalia / descrizione</h4><p class="desc">${esc(i.description)}</p></div>` : ''}
    ${i.ocr_text ? `<div class="section"><h4>Testo nell'immagine</h4><p class="desc">${esc(i.ocr_text)}</p></div>` : ''}
    ${topics.length ? `<div class="section"><h4>Argomenti</h4><div class="topics">${topics.map((t) => `<span>${esc(t)}</span>`).join('')}</div></div>` : ''}
    <div class="section">
      <label class="field">Categoria <select id="item-cat">${opts}</select></label>
      ${i.category_locked ? '<p class="muted small" style="margin-top:-6px">Scelta a mano: Albo non la cambierà.</p>' : ''}
      <label class="field">Note<textarea id="item-note" rows="3" placeholder="Aggiungi un appunto, o incolla una ricetta da un commento">${esc(i.note || '')}</textarea></label>
    </div>
    <div class="detail-actions">
      <button class="btn" id="item-save-note" type="button">${icon('save')}Salva nota</button>
      ${isRecipeCat(i.category_id) && !i.recipe ? `<button class="btn" id="item-recipe" type="button">${icon('chef')}Estrai ricetta</button>` : ''}
      ${i.image_path ? `<button class="btn" id="item-ocr" type="button">${icon('scan')}${i.ocr_text == null ? 'Leggi testo' : 'Rileggi testo'}</button>` : ''}
      <button class="btn" id="item-reprocess" type="button">${icon('refresh')}Rianalizza</button>
      <button class="btn danger" id="item-delete" type="button">${icon('trash')}Elimina</button>
    </div>`;
  const dlg = $('#dlg-item');
  dlg.showModal();

  $('#item-cat').onchange = async (e) => {
    const category_id = e.target.value || null;
    const { error } = await state.sb.from('items').update({ category_id, category_locked: true }).eq('id', i.id);
    if (error) return toast('Errore: ' + error.message);
    toast('Spostato in “' + catName(category_id) + '”');
    if (isRecipeCat(category_id) && !i.recipe) { toast('Estraggo la ricetta…', 8000); try { await processItem(i.id, { recat: true }); } catch { /* */ } }
    await refresh(); openItem(i.id);
  };
  $('#item-save-note').onclick = async () => {
    const note = $('#item-note').value.trim() || null;
    const { error } = await state.sb.from('items').update({ note }).eq('id', i.id);
    if (error) return toast('Errore: ' + error.message);
    toast('Nota salvata');
    if (!i.category_locked) { try { await processItem(i.id, { recat: true }); } catch { /* resta la categoria attuale */ } }
    await refresh(); openItem(i.id);
  };
  if ($('#item-recipe')) $('#item-recipe').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Estrazione…';
    try { await processItem(i.id, { recat: true }); } catch (err) { toast('Non riuscito: ' + (err.message || err)); }
    await refresh(); openItem(i.id);
  };
  if ($('#item-ocr')) $('#item-ocr').onclick = async (e) => {
    e.target.disabled = true;
    e.target.textContent = ocrWorkerPromise ? 'Lettura…' : 'Lettura… (la prima volta scarica ~15 MB)';
    try { const t = await ocrItem(i); toast(t ? 'Testo letto' : 'Nessun testo trovato nell\u2019immagine'); }
    catch (err) { toast('Lettura non riuscita: ' + (err.message || err)); }
    await refresh(); openItem(i.id);
  };
  $('#item-reprocess').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Analisi…';
    try { await processItem(i.id, { force: true }); toast('Analisi completata'); }
    catch (err) { toast('Analisi non riuscita: ' + (err.message || err)); }
    await refresh(); openItem(i.id);
  };
  $('#item-delete').onclick = async () => {
    if (!confirm('Eliminare definitivamente questo contenuto da Albo?')) return;
    const { error } = await state.sb.from('items').delete().eq('id', i.id);
    if (error) return toast('Errore: ' + error.message);
    if (i.image_path) await state.sb.storage.from(BUCKET).remove([i.image_path]);
    dlg.close(); toast('Eliminato'); refresh();
  };
}

// ---------- gestione categorie ----------

function renderCategoryManager() {
  const counts = new Map();
  for (const i of state.all) if (i.category_id) counts.set(i.category_id, (counts.get(i.category_id) || 0) + 1);
  $('#cat-list').innerHTML = state.categories.map((c) => `
    <li data-id="${c.id}" style="--hue:${catHue(c.name)}">
      <div class="cat-name-row">
        <span class="swatch" aria-hidden="true"></span>
        <input class="cat-name" value="${esc(c.name)}" aria-label="Nome categoria">
        <span class="muted small">${counts.get(c.id) || 0}</span>
      </div>
      <div class="row wrap">
        <button class="btn small-btn" data-act="rename" type="button">Rinomina</button>
        <select class="merge-target" aria-label="Unisci in"><option value="">Unisci in…</option>${state.categories.filter((x) => x.id !== c.id).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
        <button class="btn small-btn" data-act="merge" type="button">Unisci</button>
        <button class="btn small-btn danger" data-act="delete" type="button">Elimina</button>
      </div>
    </li>`).join('') || '<li class="muted">Nessuna categoria.</li>';
}

async function categoryAction(li, act) {
  const c = state.categories.find((x) => x.id === li.dataset.id);
  if (!c) return;
  if (act === 'rename') {
    const name = li.querySelector('.cat-name').value.trim();
    if (!name || name === c.name) return;
    const { error } = await state.sb.from('categories').update({ name }).eq('id', c.id);
    if (error) return toast(error.code === '23505' ? 'Esiste già una categoria con questo nome' : 'Errore: ' + error.message);
    toast('Categoria rinominata');
  } else if (act === 'merge') {
    const target = state.categories.find((x) => x.id === li.querySelector('.merge-target').value);
    if (!target) return toast('Scegli prima la categoria in cui unire');
    if (!confirm(`Spostare tutti i contenuti di “${c.name}” in “${target.name}” ed eliminare “${c.name}”?`)) return;
    let { error } = await state.sb.from('items').update({ category_id: target.id }).eq('category_id', c.id);
    if (!error) ({ error } = await state.sb.from('categories').update({ keywords: [...new Set([...(target.keywords || []), ...(c.keywords || []), c.name.toLowerCase()])] }).eq('id', target.id));
    if (!error) ({ error } = await state.sb.from('categories').delete().eq('id', c.id));
    if (error) return toast('Errore: ' + error.message);
    toast('Categorie unite');
  } else if (act === 'delete') {
    const n = state.all.filter((i) => i.category_id === c.id).length;
    if (!confirm(`Eliminare la categoria “${c.name}”?` + (n ? ` I suoi ${n} contenuti NON vengono cancellati: restano “Senza categoria”.` : ''))) return;
    const { error } = await state.sb.from('categories').delete().eq('id', c.id);
    if (error) return toast('Errore: ' + error.message);
    if (state.filterCat === c.id) state.filterCat = null;
    toast('Categoria eliminata');
  }
  await refresh();
  renderCategoryManager();
}

// ---------- "Condividi" dal telefono ----------

// Le condivisioni arrivano in due modi: link/testo nell'indirizzo (versione vecchia)
// oppure, con le immagini, passate dal service worker (sw.js) in una memoria temporanea.
const SHARE_CACHE = 'albo-share';

async function readSharedFromCache() {
  if (!('caches' in window)) return null;
  const cache = await caches.open(SHARE_CACHE);
  const res = await cache.match('share-data');
  if (!res) return null;
  const meta = await res.json();
  const files = [];
  for (let i = 0; i < (meta.files || 0); i++) {
    const r = await cache.match('share-file-' + i);
    if (r) { const b = await r.blob(); files.push(new File([b], decodeURIComponent(r.headers.get('x-name') || 'immagine'), { type: b.type || 'image/jpeg' })); }
  }
  return { title: meta.title || '', text: meta.text || '', url: meta.url || '', files };
}
const clearSharedCache = () => ('caches' in window ? caches.delete(SHARE_CACHE) : Promise.resolve());

async function readShare() {
  const p = new URLSearchParams(location.search);
  let share = null;
  if (p.has('condiviso')) share = await readSharedFromCache();
  else if (p.has('url') || p.has('text') || p.has('title')) share = { title: p.get('title') || '', text: p.get('text') || '', url: p.get('url') || '', files: [] };
  if (p.toString()) history.replaceState(null, '', location.pathname); // evita di salvarlo due volte ricaricando
  return share;
}

async function handleShare(share) {
  show('share');
  const files = share.files || [];
  const url = extractUrl(share.url) || extractUrl(share.text) || extractUrl(share.title);
  // se non c'è un link, il testo condiviso diventa una nota
  const note = url ? null : [share.title, share.text].filter(Boolean).join('\n');
  $('#share-status').textContent = 'Salvataggio in corso…';
  $('#share-card').innerHTML = '';
  $('#share-note-form').hidden = true;
  if (!url && !note && !files.length) { $('#share-status').textContent = 'Non ho trovato niente da salvare.'; return; }
  try {
    await Promise.all([loadCategories(), loadItems()]);
    await ensureDefaultCategories();
    let saved = [];
    if (files.length) {
      for (const f of files) saved.push(await saveImage(f, note));
      await clearSharedCache();
      $('#share-status').textContent = `Salvat${saved.length > 1 ? 'e ' + saved.length + ' immagini' : 'a l\u2019immagine'} ✓` +
        (IS_PC ? '' : ' · il testo verrà letto dal PC (o con “Leggi testo” nella scheda)');
    } else {
      await clearSharedCache();
      const res = await saveNew({ url, note });
      saved = [res];
      $('#share-status').textContent = res.existing ? 'Era già in Albo ✓'
        : res.warning ? res.warning
        : `Salvato ✓${res.category ? ' in “' + res.category + '”' : ''}${res.item.recipe ? ` · ricetta con ${res.item.recipe.ingredienti.length} ingredienti` : ''}`;
    }
    await signImages(saved.map((r) => r.item));
    await loadCategories().catch(() => {});
    $('#share-card').innerHTML = saved.map((r) => smallCardHtml(r.item, r.category)).join('');
    const form = $('#share-note-form');
    form.hidden = false;
    form.note.value = saved[0].item.note || '';
    form.onsubmit = async (e) => {
      e.preventDefault();
      const n = form.note.value.trim() || null;
      let msg = 'Nota salvata ✓';
      for (const r of saved) {
        const { error } = await state.sb.from('items').update({ note: n }).eq('id', r.item.id);
        if (error) return toast('Errore: ' + error.message);
        if (!r.item.category_locked) {
          try { const x = await processItem(r.item.id, { recat: true }); if (x.category) msg = 'Nota salvata ✓ · categoria: ' + x.category; } catch { /* */ }
        }
      }
      $('#share-status').textContent = msg;
    };
  } catch (e) {
    $('#share-status').textContent = 'Non sono riuscito a salvare: ' + (e.message || e);
  }
}

// ---------- avvio ----------

async function enterApp() {
  show('main');
  await refresh();
  await ensureDefaultCategories();
  render();
}

function bindUi() {
  $('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    $('#login-error').hidden = true;
    const { error } = await state.sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    if (error) { $('#login-error').textContent = 'Accesso non riuscito: controlla email e password.'; $('#login-error').hidden = false; return; }
    f.password.value = '';
    const pending = sessionStorage.getItem('albo-pending-share');
    sessionStorage.removeItem('albo-pending-share');
    let share = pending ? JSON.parse(pending) : null;
    if (share?.fromCache) share = await readSharedFromCache();
    if (share) handleShare(share); else enterApp();
  };

  $('#btn-logout').onclick = async () => { await state.sb.auth.signOut(); state.all = []; show('login'); };
  $('#share-open').onclick = () => enterApp();

  const dz = $('#add-form .dropzone');
  const dzText = dz.querySelector('small').textContent;
  const showFiles = () => {
    const n = $('#add-form').files.files.length;
    dz.classList.toggle('has-files', n > 0);
    dz.querySelector('small').textContent = n ? `${n} immagin${n === 1 ? 'e scelta' : 'i scelte'}` : dzText;
  };
  $('#add-form').files.onchange = showFiles;
  const openAdd = () => { $('#add-form').reset(); showFiles(); $('#dlg-add').showModal(); };
  $('#btn-add').onclick = openAdd;
  $('#fab-add').onclick = openAdd;
  $('#search-clear').onclick = async () => {
    $('#search').value = ''; $('#search-clear').hidden = true; state.query = '';
    await runSearch(); render(); $('#search').focus();
  };
  $('#add-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const raw = f.url.value.trim();
    const url = extractUrl(raw) || (raw && /^[\w-]+(\.[\w-]+)+(\/|$)/.test(raw) ? 'https://' + raw : null);
    const note = f.note.value.trim();
    const files = [...(f.files?.files || [])];
    if (!url && !note && !files.length) return toast('Inserisci un link, una nota o un\u2019immagine');
    $('#dlg-add').close();
    toast('Salvataggio e analisi in corso…', 8000);
    try {
      if (files.length) {
        for (const file of files) await saveImage(file, note);
        toast(files.length > 1 ? `Salvate ${files.length} immagini` : 'Immagine salvata', 4000);
      } else {
        const res = await saveNew({ url, note });
        toast(res.existing ? 'Era già in Albo' : res.warning || `Salvato${res.category ? ' in “' + res.category + '”' : ''}`, 4000);
      }
    } catch (err) { toast('Errore: ' + (err.message || err)); }
    refresh();
  };

  $('#btn-cats').onclick = () => { renderCategoryManager(); $('#dlg-cats').showModal(); };
  $('#new-cat-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (!name) return;
    const { error } = await state.sb.from('categories').insert({ name });
    if (error) return toast(error.code === '23505' ? 'Esiste già' : 'Errore: ' + error.message);
    e.target.reset();
    await refresh(); renderCategoryManager();
  };
  $('#cat-list').onclick = (e) => {
    const b = e.target.closest('button[data-act]');
    if (b) categoryAction(b.closest('li'), b.dataset.act);
  };

  $('#cat-chips').onclick = async (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    state.filterCat = b.dataset.cat === '' ? null : b.dataset.cat;
    await runSearch(); render();
  };
  $('#filter-source').onchange = async (e) => { state.filterSource = e.target.value; await runSearch(); render(); };
  let t;
  $('#search').oninput = (e) => {
    $('#search-clear').hidden = !e.target.value;
    clearTimeout(t);
    t = setTimeout(async () => { state.query = e.target.value; await runSearch(); render(); }, 300);
  };

  $('#list').onclick = (e) => { const c = e.target.closest('.card'); if (c) openItem(c.dataset.id); };
  $('#list').onkeydown = (e) => { if (e.key === 'Enter') { const c = e.target.closest('.card'); if (c) openItem(c.dataset.id); } };

  // chiudi finestre
  document.addEventListener('click', (e) => { if (e.target.matches('[data-close]')) e.target.closest('dialog')?.close(); });
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

  // sincronizzazione: ricarico quando torni sull'app e ogni minuto
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.user && !$('#view-main').hidden) refresh(); });
  setInterval(() => { if (!document.hidden && state.user && !$('#view-main').hidden && !document.querySelector('dialog[open]')) refresh(); }, 60000);
}

async function main() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!cfg.supabaseUrl || !cfg.supabaseKey) { show('setup'); return; }
  state.sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
  bindUi();
  const share = await readShare();
  const { data: { session } } = await state.sb.auth.getSession();
  state.user = session?.user || null;
  state.sb.auth.onAuthStateChange((_ev, s) => { state.user = s?.user || null; });
  if (!state.user) {
    // le immagini restano nella memoria temporanea finché non accedi
    if (share) sessionStorage.setItem('albo-pending-share', JSON.stringify(share.files?.length ? { fromCache: true } : share));
    show('login');
    return;
  }
  if (share) handleShare(share); else enterApp();
}

main();
