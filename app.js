// ============================================================
// ALBO - l'app (funziona uguale su PC e su Android)
// ============================================================
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const cfg = window.ALBO_CONFIG || {};
const $ = (s, el = document) => el.querySelector(s);
const ITEM_COLS = 'id,url,title,description,note,author,source,image_url,image_path,category_id,category_locked,topics,recipe,ocr_text,fatto,luogo,lat,lon,ver,sottocategoria,status,status_note,created_at';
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
  filterSub: null,  // sottocategoria scelta ('' = senza sottocategoria)
  sort: '',         // '' più recenti, 'az' alfabetico, 'veloci' ricette più rapide
  filterSource: '',
  filterDone: '',   // '' tutti, 'todo' da fare, 'done' fatti
  related: [],      // risultati collegati (ricerca per significato)
  shop: [],         // lista della spesa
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
  if (/(^|\.)tiktokv?\.com$/.test(host)) return 'tiktok';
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
  check: '<path d="M20 6 9 17l-5-5"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.3a2 2 0 0 0 2-1.5L22 7H6"/>',
  mappin: '<path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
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
  state.related = [];
  expandSearch(state.query.trim()); // in sottofondo: aggiunge i risultati "collegati"
}

// Ricerca per significato: l'IA suggerisce parole collegate ("dolci" -> torta, tiramisù...)
const expandCache = new Map();
async function expandSearch(q) {
  if (q.length < 3) return;
  try {
    let parole = expandCache.get(q.toLowerCase());
    if (!parole) {
      const { data, error } = await state.sb.functions.invoke('process-item', { body: { expand: q } });
      if (error) return;
      parole = data?.parole || [];
      expandCache.set(q.toLowerCase(), parole);
    }
    if (!parole.length || state.query.trim() !== q) return;
    const q2 = parole.map((p) => '"' + p.replace(/"/g, '') + '"').join(' or ');
    const { data } = await state.sb.rpc('search_items', {
      q: q2,
      cat: state.filterCat && state.filterCat !== 'none' ? state.filterCat : null,
      src: state.filterSource || null,
      uncategorized: state.filterCat === 'none',
    }).select(ITEM_COLS);
    if (state.query.trim() !== q || !state.results) return;
    const seen = new Set(state.results.map((i) => i.id));
    state.related = (data || []).filter((i) => !seen.has(i.id));
    if (state.related.length) render();
  } catch { /* la ricerca normale resta valida */ }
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
    if ($('#dlg-dups').open) renderDups();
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

// Sul PC, mentre Albo è aperto, lavora con calma in sottofondo:
// 1) analizza i contenuti importati o rimasti in attesa, 2) legge il testo nelle immagini,
// 3) cerca i luoghi per la mappa nei contenuti salvati prima di questa funzione.
let bgRunning = false;
const bgFailed = new Set();
// Descrizione in inglese? Conto le paroline tipiche delle due lingue, senza guardare i link.
export function inInglese(d) {
  const t = (d || '').replace(/https?:\S+/g, '');
  const en = (t.match(/\b(the|and|with|for|your|that|of|to|is|from|this|on|in|by|how|you|are)\b/gi) || []).length;
  const it = (t.match(/(?<![\p{L}])(il|lo|la|le|gli|i|di|che|e|per|con|un|una|del|della|dei|delle|nel|da|al|alla|sono|è)(?![\p{L}])/giu) || []).length;
  return en >= 2 && en > it;
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function runOcrQueue() {
  if (!IS_PC || bgRunning || !state.user) return;
  bgRunning = true;
  let done = 0;
  let limiti = 0;
  const info = (t) => { $('#ocr-info').textContent = t; $('#ocr-info').hidden = !t; };
  try {
    for (let guard = 0; guard < 2000; guard++) {
      if (document.hidden) { await sleep(5000); continue; }
      const pend = state.all.filter((i) => i.status === 'in_attesa' && Date.now() - new Date(i.created_at) > 60000 && !bgFailed.has('p' + i.id));
      const ocr = state.all.filter((i) => i.image_path && i.ocr_text == null && !bgFailed.has('o' + i.id));
      const old = state.all.filter((i) => (i.ver || 1) < 2 && i.status !== 'in_attesa' && !bgFailed.has('l' + i.id));
      const ric = state.all.filter((i) => i.recipe?.da_tradurre && !bgFailed.has('t' + i.id));
      // ver 3 = descrizione già tradotta
      const desc = state.all.filter((i) => i.ver === 2 && i.status !== 'in_attesa' && !bgFailed.has('t' + i.id) && inInglese(i.description));
      const trad = ric.length ? ric : desc;
      if (pend.length) {
        info(`Completo i contenuti in attesa… (${pend.length} da fare)`);
        const it = pend[0];
        try { const r = await processItem(it.id); Object.assign(it, r.item || { status: 'pronto' }); done++; } catch { bgFailed.add('p' + it.id); }
        await sleep(2500); // con calma: rispetta i limiti gratuiti di Groq e dei siti
      } else if (ocr.length) {
        info(`Leggo il testo nelle immagini… (${ocr.length} da fare)`);
        const it = ocr[0];
        try { await ocrItem(it); done++; } catch (e) { console.warn('OCR', e); bgFailed.add('o' + it.id); }
      } else if (trad.length) {
        info(`Traduco le ${ric.length ? 'ricette' : 'descrizioni'} in italiano… (${trad.length} da fare)`);
        const it = trad[0];
        let pausa = 7000; // limiti gratuiti di Groq: poche richieste al minuto
        try {
          const r = await processItem(it.id, ric.length ? { translate: true } : { descrizione: true });
          if (!r.skipped) { Object.assign(it, r.item); done++; limiti = 0; if (!ric.length && it.ver !== 3) bgFailed.add('t' + it.id); }
          else if (/limite gratuito/.test(r.motivo || '')) {
            // limite al minuto: aspetto e riprovo. Se continua è quello del giorno: mi fermo fino alla prossima apertura.
            if (++limiti <= 3) { info('Traduzioni in pausa per un minuto (limite gratuito dell’IA)…'); pausa = 65000; }
            else trad.forEach((x) => bgFailed.add('t' + x.id));
          } else bgFailed.add('t' + it.id);
        } catch { bgFailed.add('t' + it.id); }
        await sleep(pausa);
      } else if (old.length) {
        info(`Cerco i luoghi per la mappa… (${old.length} da fare)`);
        const it = old[0];
        try { const r = await processItem(it.id, { place: true }); if (r.skipped) bgFailed.add('l' + it.id); else Object.assign(it, r.item); done++; } catch { bgFailed.add('l' + it.id); }
        await sleep(2500);
      } else break;
    }
  } finally {
    bgRunning = false;
    info('');
    if (done) refresh();
  }
}

// ---------- disegno della pagina ----------

const doneOk = (i) => !state.filterDone || (state.filterDone === 'done' ? i.fatto : !i.fatto);
// minuti di una ricetta: "1 h 15 min" -> 75 (se manca il totale, preparazione + cottura)
export function recipeMinutes(r) {
  const min = (t) => {
    const h = /([\d.,]+)\s*(?:h|or[ae])/i.exec(t || ''), m = /(\d+)\s*min/i.exec(t || '');
    return h || m ? (h ? parseFloat(h[1].replace(',', '.')) * 60 : 0) + (m ? +m[1] : 0) : null;
  };
  if (!r) return Infinity;
  const tot = min(r.tempo_totale), p = min(r.tempo_preparazione), c = min(r.tempo_cottura);
  return tot ?? (p != null || c != null ? (p || 0) + (c || 0) : Infinity);
}
function sortItems(items) {
  if (state.sort === 'az') return [...items].sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'it', { sensitivity: 'base', numeric: true }));
  if (state.sort === 'veloci') {
    const t = new Map(items.map((i) => [i.id, recipeMinutes(i.recipe)]));
    return [...items].filter((i) => i.recipe).sort((a, b) => (t.get(a.id) === t.get(b.id) ? 0 : t.get(a.id) - t.get(b.id)));
  }
  return items; // già in ordine: dal più recente, oppure per pertinenza se stai cercando
}
const subOk = (i) => state.filterSub === null || (i.sottocategoria || '') === state.filterSub;
const subsOf = (catId) => [...new Set(state.all.filter((i) => i.category_id === catId && i.sottocategoria).map((i) => i.sottocategoria))].sort((a, b) => a.localeCompare(b, 'it'));

function visibleItems() {
  if (state.results) return state.results.filter((i) => doneOk(i) && subOk(i));
  return state.all.filter((i) => subOk(i) &&
    (state.filterCat === null || (state.filterCat === 'none' ? !i.category_id : i.category_id === state.filterCat)) &&
    (!state.filterSource || i.source === state.filterSource) && doneOk(i));
}

// "Riscopri": ogni giorno un contenuto non ancora fatto, salvato da almeno 3 giorni.
function rediscoverItem() {
  const pool = state.all.filter((i) => !i.fatto && Date.now() - new Date(i.created_at) > 3 * 86400000);
  if (!pool.length) return null;
  const day = Math.floor(Date.now() / 86400000);
  return pool[day % pool.length];
}
function renderRediscover() {
  const el = $('#rediscover');
  const plain = !state.results && !state.sort && state.filterCat === null && !state.filterSource && !state.filterDone;
  const i = plain ? rediscoverItem() : null;
  if (!i) { el.hidden = true; return; }
  const src = imgFor(i);
  el.innerHTML = `${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer">` : `<span class="rd-ph">${icon(SOURCE_ICON[i.source] || 'globe')}</span>`}
    <div class="rd-text">
      <div class="rd-kicker">Riscopri · salvato il ${fmtDate(i.created_at)}</div>
      <div class="rd-title">${esc(titleOf(i))}</div>
      <div class="row"><button class="btn small-btn primary" data-rd="open" type="button">Apri</button>
      <button class="btn small-btn" data-rd="done" type="button">${icon('check')}Fatto</button></div>
    </div>`;
  el.hidden = false;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-rd]');
    if (!b) return;
    if (b.dataset.rd === 'open') openItem(i.id);
    else { await setDone(i, true); }
  };
}
async function setDone(i, value) {
  const { error } = await state.sb.from('items').update({ fatto: value }).eq('id', i.id);
  if (error) return toast('Errore: ' + error.message);
  toast(value ? 'Segnato come fatto ✓' : 'Rimesso tra le cose da fare');
  await refresh();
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

  // seconda riga: le sottocategorie della categoria scelta
  const subs = state.filterCat && state.filterCat !== 'none' ? subsOf(state.filterCat) : [];
  if (state.filterSub !== null && state.filterSub !== '' && !subs.includes(state.filterSub)) state.filterSub = null;
  $('#sub-chips').hidden = !subs.length;
  if (subs.length) {
    const inCat = state.all.filter((i) => i.category_id === state.filterCat);
    const n = (s) => inCat.filter((i) => (i.sottocategoria || '') === s).length;
    const sc = (s, label, q) => `<button class="chip ${state.filterSub === s ? 'active' : ''}" type="button" data-sub="${s === null ? '*' : esc(s)}" style="--hue:${catHue(catName(state.filterCat))}" aria-pressed="${state.filterSub === s}">${esc(label)}<span class="count">${q}</span></button>`;
    $('#sub-chips').innerHTML = sc(null, 'Tutto', inCat.length) + subs.map((s) => sc(s, s, n(s))).join('') + (n('') ? sc('', 'Altro', n('')) : '');
  }
  $('#sort').options[0].textContent = state.results ? 'Più pertinenti' : 'Più recenti';

  renderRediscover();
  const items = sortItems(visibleItems());
  $('#list-info').textContent = state.results ? `${items.length} risultat${items.length === 1 ? 'o' : 'i'} per “${state.query.trim()}”` : '';
  const related = state.results ? sortItems(state.related.filter((i) => doneOk(i) && subOk(i))) : [];
  $('#list').innerHTML = (items.length || related.length ? items.map(cardHtml).join('') : emptyHtml()) +
    (related.length ? `<div class="related-head">${icon('spark')}Collegati alla tua ricerca</div>` + related.map(cardHtml).join('') : '');
  const all = items.concat(related);
  signImages(all).then(() => {
    for (const el of document.querySelectorAll('#list .card')) {
      const it = all.find((x) => x.id === el.dataset.id);
      const img = el.querySelector('img');
      const src = it && imgFor(it);
      if (img && src && img.getAttribute('src') !== src) img.src = src;
    }
  });
}

function emptyHtml() {
  const filtered = state.results || state.filterCat !== null || state.filterSource || state.filterDone || state.sort;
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
  const recipe = (i.recipe ? `<span class="recipe-flag">${icon('chef')}Ricetta</span>` : '') + (i.fatto ? `<span class="done-flag">${icon('check')}Fatto</span>` : '');
  if (!src) {
    // senza immagine: foglietto colorato con l'inizio del testo
    // il testo sotto il titolo, senza ripetere la prima riga se è uguale al titolo
    let text = i.note || i.description || '';
    if (i.title && text.trim().startsWith(i.title.trim())) text = text.trim().slice(i.title.trim().length).trim();
    return `<article class="card note-card ${i.fatto ? 'is-done' : ''}" data-id="${i.id}" tabindex="0" style="--hue:${hue}">
      <div class="card-body">
        <span class="src-inline">${icon(SOURCE_ICON[i.source] || 'globe')}${esc(SOURCE_LABEL[i.source] || i.source)}</span>
        <h3>${esc(titleOf(i))}</h3>
        ${text ? `<p class="note-text">${esc(text)}</p>` : ''}
        <div class="row" style="margin:6px 0 10px">${catPill(i.category_id)}${i.recipe ? '<span class="pill" style="--hue:150">Ricetta</span>' : ''}${i.fatto ? `<span class="done-flag">${icon('check')}Fatto</span>` : ''}</div>
        ${foot}
      </div>
    </article>`;
  }
  return `<article class="card ${i.fatto ? 'is-done' : ''}" data-id="${i.id}" tabindex="0" style="--hue:${hue}">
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

// ---------- dosi per un numero diverso di persone ----------

const FRAC = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const NUM = '(\\d+\\/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])';
const RE_LEAD_QTY = new RegExp('^' + NUM + '(\\s*[-–]\\s*' + NUM + ')?');
const toNum = (t) => {
  t = t.trim();
  if (/^\d+\/\d+$/.test(t)) { const [a, b] = t.split('/'); return +a / +b; }
  const f = t.match(/[½¼¾⅓⅔⅛]$/);
  const n = parseFloat(t.replace(/[½¼¾⅓⅔⅛]/g, '').replace(',', '.')) || 0;
  return n + (f ? FRAC[f[0]] : 0);
};
export const fmtQty = (n) => {
  const r = n >= 100 ? Math.round(n / 5) * 5 : n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
  return String(r || Math.round(n * 100) / 100).replace('.', ',');
};
// "200 g di farina" con fattore 1,5 -> "300 g di farina". Cambia solo la quantità iniziale.
const RE_MEASURE = /^\s*(kg|g|gr|mg|l|ml|cl|dl|cucchiai|cucchiaio|cucchiaini|cucchiaino|tazze|tazza|bicchieri|bicchiere|pizzic\w*|cm)\b/i;
export function scaleIngredient(t, f) {
  if (!t || f === 1) return t;
  const m = t.match(RE_LEAD_QTY);
  // senza unità di misura sono pezzi (uova, spicchi…): arrotondo a mezzo, o all'intero da 3 in su
  const pieces = m && !RE_MEASURE.test(t.slice(m[0].length));
  const q = (n) => (pieces ? fmtQty(n >= 3 ? Math.round(n) : Math.max(0.5, Math.round(n * 2) / 2)) : fmtQty(n));
  return t.replace(RE_LEAD_QTY, (all, a, rng, b) => q(toNum(a) * f) + (b ? '-' + q(toNum(b) * f) : ''));
}
const servFactor = (r, n) => (r?.porzioni_n ? n / r.porzioni_n : 1);

function recipeHtml(i) {
  const r = i.recipe;
  if (!r) return '';
  const base = r.porzioni_n || 0;
  const step = base > 12 ? Math.ceil(base / 6) : 1;
  const info = [
    !base && r.porzioni && ['Porzioni', r.porzioni],
    r.tempo_preparazione && ['Preparazione', r.tempo_preparazione],
    r.tempo_cottura && ['Cottura', r.tempo_cottura],
    r.tempo_totale && ['Totale', r.tempo_totale],
  ].filter(Boolean);
  return `<section class="recipe-box">
    <h3>${esc(r.nome || 'Ricetta')}</h3>
    ${info.length ? `<div class="recipe-info">${info.map(([k, v]) => `<span><b>${esc(k)}</b>${esc(v)}</span>`).join('')}</div>` : ''}
    ${base ? `<div class="servings" data-base="${base}" data-step="${step}">
      <span>Dosi per</span>
      <button class="icon-btn" type="button" data-serv="-1" aria-label="Meno">−</button>
      <input id="serv-n" type="number" min="1" max="999" value="${base}" inputmode="numeric" aria-label="Numero di ${esc(r.porzioni_tipo || 'persone')}">
      <button class="icon-btn" type="button" data-serv="1" aria-label="Più">+</button>
      <span>${esc(r.porzioni_tipo || 'persone')}</span>
      <small class="muted" id="serv-hint" hidden>ricetta originale: ${base}</small>
    </div>` : ''}
    ${r.ingredienti?.length ? `<h4>Ingredienti</h4><ul class="ingredients">${r.ingredienti.map((x) => `<li><label><input type="checkbox"> <span data-orig="${esc(x)}">${esc(x)}</span></label></li>`).join('')}</ul>` : ''}
    ${r.passaggi?.length ? `<h4>Procedimento</h4><ol class="steps">${r.passaggi.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
    <button class="btn small-btn" id="item-shop" type="button">${icon('cart')}Aggiungi alla lista della spesa</button>
    <p class="muted small">${r.da_tradurre ? 'Traduzione in italiano e conversione delle misure in attesa (limite gratuito dell’IA): Albo riprova da solo sul PC. ' : ''}${r.fonte === 'sito' ? 'Ricetta letta dalla fonte originale.' : 'Ricetta estratta dal testo con l’IA: controlla le quantità.'}</p>
  </section>`;
}

// testo sicuro con i link cliccabili
export const linkify = (t) => esc(t).replace(/https?:\/\/[^\s<]+/g, (u) => {
  const fine = u.match(/(?:&quot;|&#39;|&gt;|[.,;:!?)\]])+$/)?.[0] || '';
  const l = u.slice(0, u.length - fine.length);
  return `<a href="${l}" target="_blank" rel="noopener noreferrer">${l}</a>${fine}`;
});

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
    ${i.luogo ? `<p class="place-line">${icon('mappin')}<span>${esc(i.luogo)}</span>${i.lat != null ? '<button class="btn small-btn" id="item-map" type="button">Vedi sulla mappa</button>' : ''}</p>` : ''}
    ${i.status_note ? `<p class="warn">${esc(i.status_note)}</p>` : ''}
    ${i.url ? `<a class="btn primary block" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${icon('external')}Apri l'originale</a>` : ''}
    ${recipeHtml(i)}
    ${i.description ? `<div class="section"><h4>Didascalia / descrizione</h4><p class="desc">${linkify(i.description)}</p></div>` : ''}
    ${i.ocr_text ? `<div class="section"><h4>Testo nell'immagine</h4><p class="desc">${esc(i.ocr_text)}</p></div>` : ''}
    ${topics.length ? `<div class="section"><h4>Argomenti</h4><div class="topics">${topics.map((t) => `<span>${esc(t)}</span>`).join('')}</div></div>` : ''}
    <div class="section">
      <label class="field">Categoria <select id="item-cat">${opts}</select></label>
      ${i.category_id ? `<label class="field">Sottocategoria <select id="item-sub"><option value="">Nessuna</option>${subsOf(i.category_id).map((s) => `<option ${s === i.sottocategoria ? 'selected' : ''}>${esc(s)}</option>`).join('')}<option value="+">+ Nuova sottocategoria…</option></select></label>` : ''}
      ${i.category_locked ? '<p class="muted small" style="margin-top:-6px">Scelta a mano: Albo non la cambierà.</p>' : ''}
      <label class="field">Note<textarea id="item-note" rows="3" placeholder="Aggiungi un appunto, o incolla una ricetta da un commento">${esc(i.note || '')}</textarea></label>
    </div>
    <div class="detail-actions">
      <button class="btn" id="item-save-note" type="button">${icon('save')}Salva nota</button>
      ${isRecipeCat(i.category_id) && !i.recipe ? `<button class="btn" id="item-recipe" type="button">${icon('chef')}Estrai ricetta</button>` : ''}
      ${i.image_path ? `<button class="btn" id="item-ocr" type="button">${icon('scan')}${i.ocr_text == null ? 'Leggi testo' : 'Rileggi testo'}</button>` : ''}
      <button class="btn" id="item-reprocess" type="button">${icon('refresh')}Rianalizza</button>
      <button class="btn ${i.fatto ? 'is-done' : ''}" id="item-done" type="button">${icon('check')}${i.fatto ? 'Fatto' : 'Segna come fatto'}</button>
      <button class="btn danger" id="item-delete" type="button">${icon('trash')}Elimina</button>
    </div>`;
  const dlg = $('#dlg-item');
  dlg.showModal();

  $('#item-cat').onchange = async (e) => {
    const category_id = e.target.value || null;
    const { error } = await state.sb.from('items').update({ category_id, category_locked: true, ...(category_id !== i.category_id && { sottocategoria: null }) }).eq('id', i.id);
    if (error) return toast('Errore: ' + error.message);
    toast('Spostato in “' + catName(category_id) + '”');
    if (isRecipeCat(category_id) && !i.recipe) { toast('Estraggo la ricetta…', 8000); try { await processItem(i.id, { recat: true }); } catch { /* */ } }
    await refresh(); openItem(i.id);
  };
  if ($('#item-sub')) $('#item-sub').onchange = async (e) => {
    let s = e.target.value || null;
    if (s === '+') {
      s = (prompt('Nome della nuova sottocategoria:') || '').trim().slice(0, 40);
      if (!s) { e.target.value = i.sottocategoria || ''; return; }
      s = subsOf(i.category_id).find((x) => x.toLowerCase() === s.toLowerCase()) || s;
    }
    const { error } = await state.sb.from('items').update({ sottocategoria: s }).eq('id', i.id);
    if (error) return toast('Errore: ' + error.message);
    toast(s ? `Spostato in “${s}”` : 'Sottocategoria tolta');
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
  $('#item-done').onclick = async () => { await setDone(i, !i.fatto); openItem(i.id); };
  const servBox = $('#item-body .servings');
  const servN = () => Math.max(1, Math.min(999, parseInt($('#serv-n')?.value, 10) || i.recipe?.porzioni_n || 1));
  const applyServ = () => {
    const f = servFactor(i.recipe, servN());
    document.querySelectorAll('#item-body .ingredients [data-orig]').forEach((el) => { el.textContent = scaleIngredient(el.dataset.orig, f); });
    if ($('#serv-hint')) $('#serv-hint').hidden = f === 1;
  };
  if (servBox) {
    servBox.querySelectorAll('[data-serv]').forEach((b) => b.onclick = () => {
      $('#serv-n').value = Math.max(1, servN() + Number(b.dataset.serv) * Number(servBox.dataset.step));
      applyServ();
    });
    $('#serv-n').oninput = applyServ;
  }
  if ($('#item-shop')) $('#item-shop').onclick = async () => { await addToShopping(i.recipe, servBox ? servN() : null); };
  if ($('#item-map')) $('#item-map').onclick = () => { $('#dlg-item').close(); openMap(i.id); };
  $('#item-delete').onclick = async () => {
    if (await deleteItem(i, 'Eliminare definitivamente questo contenuto da Albo?')) dlg.close();
  };
}

async function deleteItem(i, domanda) {
  if (!confirm(domanda)) return false;
  const { error } = await state.sb.from('items').delete().eq('id', i.id);
  if (error) { toast('Errore: ' + error.message); return false; }
  if (i.image_path) await state.sb.storage.from(BUCKET).remove([i.image_path]);
  toast('Eliminato');
  await refresh();
  return true;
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

// Dopo una condivisione: scegli tu la categoria, se quella trovata da Albo non va bene.
function renderShareCats(saved) {
  const cur = saved[0].item.category_id;
  const chip = (c) => `<button class="chip ${c.id === cur ? 'active' : ''}" type="button" data-pick="${c.id}" style="--hue:${catHue(c.name)}" aria-pressed="${c.id === cur}"><span class="dot"></span>${esc(c.name)}</button>`;
  $('#share-cat-list').innerHTML = state.categories.map(chip).join('') + '<button class="chip new" type="button" data-pick="new">+ Nuova categoria</button>';
  $('#share-cats').hidden = false;
  $('#share-cat-list').onclick = async (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    let id = b.dataset.pick;
    if (id === 'new') {
      const name = (prompt('Nome della nuova categoria:') || '').trim();
      if (!name) return;
      const ex = state.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (ex) id = ex.id;
      else {
        const { data, error } = await state.sb.from('categories').insert({ name, keywords: [] }).select('id,name,keywords').single();
        if (error) return toast('Errore: ' + error.message);
        state.categories.push(data);
        state.categories.sort((x, y) => x.name.localeCompare(y.name));
        id = data.id;
      }
    }
    const cat = state.categories.find((c) => c.id === id);
    if (!cat) return;
    for (const r of saved) {
      // "bloccata": l'IA non la cambierà più
      const sottocategoria = r.item.category_id === id ? r.item.sottocategoria || null : null;
      const { error } = await state.sb.from('items').update({ category_id: id, category_locked: true, sottocategoria }).eq('id', r.item.id);
      if (error) return toast('Errore: ' + error.message);
      Object.assign(r.item, { category_id: id, category_locked: true, sottocategoria });
      r.category = cat.name;
    }
    $('#share-status').textContent = `Spostato in “${cat.name}” ✓`;
    $('#share-card').innerHTML = saved.map((r) => smallCardHtml(r.item, r.category)).join('');
    renderShareCats(saved);
    // se ora è una ricetta, provo a estrarre ingredienti e passaggi
    if (norm(cat.name) === 'ricette') {
      for (const r of saved) {
        if (r.item.recipe) continue;
        try {
          const x = await processItem(r.item.id, { recat: true });
          if (x.item) Object.assign(r.item, x.item);
          if (x.item?.recipe) $('#share-status').textContent = `Spostato in “${cat.name}” ✓ · ricetta con ${x.item.recipe.ingredienti.length} ingredienti`;
        } catch { /* la categoria resta comunque cambiata */ }
      }
    }
  };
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
  $('#share-cats').hidden = true;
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
    renderShareCats(saved);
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

// ---------- lista della spesa ----------

const norm = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const UNIT = '(kg|g|gr|grammi|mg|l|litri|litro|ml|cl|dl|cucchiai|cucchiaio|cucchiaini|cucchiaino|tazze|tazza|bicchieri|bicchiere|pz|pezzi|spicchi|spicchio|fogli|foglie|bustine|bustina)';
const RE_QTY_FIRST = new RegExp('^(\\d+(?:[.,]\\d+)?)\\s*' + UNIT + '?\\.?\\s+(?:di\\s+|d\u2019|d\')?(.+)$', 'i');
const RE_QTY_LAST = new RegExp('^(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s*' + UNIT + '?$', 'i');
const normUnit = (u) => ({ gr: 'g', grammi: 'g', litro: 'l', litri: 'l' }[u] || u);

// "400 g di mascarpone" / "Spaghetti 320 g" / "2 uova" -> quantità, unità, nome
export function parseIngredient(t) {
  const x = (t || '').trim().replace(/\s+/g, ' ');
  let m = x.match(RE_QTY_FIRST);
  if (m) return { qty: parseFloat(m[1].replace(',', '.')), unit: normUnit((m[2] || '').toLowerCase()), name: m[3].trim() };
  m = x.match(RE_QTY_LAST);
  if (m) return { qty: parseFloat(m[2].replace(',', '.')), unit: normUnit((m[3] || '').toLowerCase()), name: m[1].trim() };
  return { qty: null, unit: '', name: x };
}
const ingKey = (p) => norm(p.name).replace(/\([^)]*\)/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim() + '|' + p.unit;
export const fmtIngredient = (p) => (p.qty == null ? p.name : `${+p.qty.toFixed(2)}${p.unit ? ' ' + p.unit + ' di' : ''} ${p.name}`);

async function loadShopping() {
  const { data, error } = await state.sb.from('shopping_items').select('*').order('created_at');
  if (error) { toast('Lista della spesa non disponibile: ' + error.message); return; }
  state.shop = data;
}

// Aggiunge gli ingredienti di una ricetta, sommando quelli uguali già in lista (es. 200 g + 100 g di farina).
async function addToShopping(recipe, persone = null) {
  if (!recipe?.ingredienti?.length) return;
  await loadShopping();
  let added = 0, merged = 0;
  const f = persone ? servFactor(recipe, persone) : 1;
  for (const ing0 of recipe.ingredienti) {
    const ing = scaleIngredient(ing0, f);
    const p = parseIngredient(ing);
    const k = ingKey(p);
    const ex = p.qty != null && state.shop.find((x) => !x.fatto && (() => { const q = parseIngredient(x.testo); return q.qty != null && ingKey(q) === k; })());
    if (ex) {
      const q = parseIngredient(ex.testo);
      const testo = fmtIngredient({ ...q, qty: q.qty + p.qty });
      await state.sb.from('shopping_items').update({ testo, ricetta: [...new Set([...(ex.ricetta || '').split(' + '), recipe.nome].filter(Boolean))].join(' + ') }).eq('id', ex.id);
      ex.testo = testo; merged++;
    } else {
      const { data } = await state.sb.from('shopping_items').insert({ testo: ing, ricetta: recipe.nome || null }).select().single();
      if (data) state.shop.push(data);
      added++;
    }
  }
  toast(`Lista della spesa: ${added} aggiunti${merged ? `, ${merged} sommati a quelli già presenti` : ''}`, 4000);
}

function renderShopping() {
  $('#shop-list').innerHTML = state.shop.length ? state.shop.map((x) => `
    <li data-id="${x.id}">
      <label><input type="checkbox" ${x.fatto ? 'checked' : ''}><span>${esc(x.testo)}${x.ricetta ? `<span class="from">${esc(x.ricetta)}</span>` : ''}</span></label>
      <button class="icon-btn small" data-del type="button" aria-label="Togli">${icon('x')}</button>
    </li>`).join('') : '<li class="empty">La lista è vuota. Apri una ricetta e premi “Aggiungi alla lista della spesa”.</li>';
}

// ---------- mappa (OpenStreetMap + Leaflet, gratuiti) ----------

let leafletReady = null, mapObj = null, mapLayer = null;
function loadLeaflet() {
  if (!leafletReady) {
    leafletReady = new Promise((ok, ko) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(l);
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
      sc.onload = () => ok(window.L);
      sc.onerror = () => { leafletReady = null; ko(new Error('Leaflet')); };
      document.head.appendChild(sc);
    });
  }
  return leafletReady;
}

async function openMap(focusId) {
  $('#dlg-map').showModal();
  const places = state.all.filter((i) => i.lat != null && i.lon != null);
  $('#map-info').textContent = places.length
    ? `${places.length} ${places.length === 1 ? 'posto' : 'posti'} dai tuoi salvati. Tocca un segnaposto per aprirlo.`
    : 'Ancora nessun posto. Quando salvi ristoranti, locali o mete di viaggio, Albo li mette qui da solo.';
  let L;
  try { L = await loadLeaflet(); } catch { $('#map-info').textContent = 'Mappa non disponibile: controlla la connessione.'; return; }
  if (!mapObj) {
    mapObj = L.map('map');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(mapObj);
    mapLayer = L.layerGroup().addTo(mapObj);
  }
  mapLayer.clearLayers();
  const markers = new Map();
  for (const i of places) {
    const hue = i.category_id ? catHue(catName(i.category_id)) : 220;
    const m = L.circleMarker([i.lat, i.lon], { radius: 9, color: '#fff', weight: 2, fillColor: `hsl(${hue} 70% 50%)`, fillOpacity: 1 })
      .bindPopup(`<div class="map-pop"><strong>${esc(titleOf(i))}</strong><div class="small">${esc(i.luogo || '')}</div><button data-open="${i.id}" type="button">Apri</button></div>`);
    mapLayer.addLayer(m);
    markers.set(i.id, m);
  }
  setTimeout(() => {
    mapObj.invalidateSize();
    const f = places.find((p) => p.id === focusId);
    if (f) { mapObj.setView([f.lat, f.lon], 15); markers.get(f.id)?.openPopup(); }
    else if (places.length) mapObj.fitBounds(places.map((p) => [p.lat, p.lon]), { padding: [40, 40], maxZoom: 14 });
    else mapObj.setView([41.9, 12.5], 5);
  }, 200);
}

// ---------- import dei salvati (file "scarica i tuoi dati") ----------

export function extractImportLinks(text) {
  const t = (text || '').replace(/\\\//g, '/');
  const re = /https?:\/\/(?:www\.)?(?:instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/[\w-]+|tiktok\.com\/@[\w.-]+\/video\/\d+|tiktokv\.com\/share\/video\/\d+|vm\.tiktok\.com\/\w+)\/?/gi;
  return [...new Set((t.match(re) || []).map(cleanUrl))];
}

// CSV esportato dalla vecchia app (colonne Title, Type, Link, Summary…)
export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  const t = (text || '').replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some((x) => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, k) => [h, (r[k] || '').trim()])));
}

const TYPE_CATEGORY = {
  recipes: 'Ricette', workouts: 'Fitness', places: 'Viaggi', software: 'Software', tutorials: 'Tutorial',
  films: 'Film', books: 'Libri', products: 'Prodotti', 'tv shows': 'Serie TV',
};

export function csvToItems(records) {
  return records.filter((r) => r.Link && /^https?:\/\//i.test(r.Link) && (r.Title || r.Summary)).map((r) => {
    const type = (r.Type || '').trim();
    const cats = (r.Collections || '').split(/[|;,]/).map((s) => s.trim()).filter(Boolean);
    const attrs = (r.Attributes || '').split('|').map((s) => s.trim()).filter(Boolean);
    const info = [r.Subtitle, attrs.join(' · ')].filter(Boolean).join(' — ');
    return {
      url: r.Link,
      title: r.Title || null,
      description: [info, r.Summary].filter(Boolean).join('\n\n') || null,
      note: r.Notes || null,
      topics: [type, ...attrs.filter((a) => !/^[\d.,]+$/.test(a))].filter(Boolean).join(', ') || null,
      image_url: /^https?:\/\//i.test(r['Cover image'] || '') ? r['Cover image'] : null,
      fatto: /^(yes|s[iì]|true|1)$/i.test(r.Done || ''),
      categoria: cats[0] || TYPE_CATEGORY[type.toLowerCase()] || type || null,
      luogo: type.toLowerCase() === 'places',
    };
  });
}

async function importCsv(text) {
  const parsed = csvToItems(parseCsv(text));
  if (!parsed.length) return toast('Non ho trovato salvataggi in questo file CSV.', 5000);
  const have = new Set(state.all.map((i) => i.url));
  const nuovi = parsed.filter((p) => !have.has(p.url));
  if (!nuovi.length) return toast(`Tutti i ${parsed.length} salvataggi erano già in Albo.`, 4000);
  // categorie: riuso quelle con lo stesso nome, creo le mancanti
  const byName = new Map(state.categories.map((c) => [c.name.toLowerCase(), c.id]));
  const mancanti = [...new Set(nuovi.map((p) => p.categoria).filter((n) => n && !byName.has(n.toLowerCase())))];
  if (mancanti.length) {
    const { data, error } = await state.sb.from('categories').insert(mancanti.map((name) => ({ name, keywords: [] }))).select('id,name');
    if (error) return toast('Errore nel creare le categorie: ' + error.message, 6000);
    for (const c of data) byName.set(c.name.toLowerCase(), c.id);
  }
  const rows = nuovi.map(({ categoria, luogo, ...p }) => {
    const category_id = categoria ? byName.get(categoria.toLowerCase()) : null;
    // ver 1 solo per i luoghi: il PC poi cerca le coordinate per la mappa
    const daCompletare = /^https?:\/\/(www\.)?albo\.inc\/extracts\//i.test(p.url);
    return { ...p, source: 'web', category_id: category_id || null, category_locked: !!category_id, status: daCompletare ? 'in_attesa' : 'pronto', ver: luogo ? 1 : 2 };
  });
  for (let k = 0; k < rows.length; k += 200) {
    const { error } = await state.sb.from('items').insert(rows.slice(k, k + 200));
    if (error) return toast('Errore durante l’import: ' + error.message, 6000);
  }
  const luoghi = rows.filter((r) => r.ver === 1).length;
  const attesa = rows.filter((r) => r.status === 'in_attesa').length;
  toast(`Importati ${rows.length} salvataggi in ${new Set(nuovi.map((p) => p.categoria)).size} categorie.` + (attesa ? ' Con Albo aperto sul PC recupero link originali, ingredienti e immagini (circa 15 al minuto).' : luoghi ? ` Il PC ora cerca i ${luoghi} luoghi per la mappa.` : ''), 9000);
  await refresh();
}

async function importFiles(files) {
  const csv = files.find((f) => /\.csv$/i.test(f.name));
  if (csv) return importCsv(await csv.text());
  let links = [];
  for (const f of files) links = links.concat(extractImportLinks(await f.text()));
  links = [...new Set(links)];
  const have = new Set(state.all.map((i) => i.url));
  const nuovi = links.filter((u) => !have.has(u));
  if (!links.length) return toast('Non ho trovato link di Instagram o TikTok in questo file.', 5000);
  if (!nuovi.length) return toast(`Tutti i ${links.length} link erano già in Albo.`, 4000);
  for (let k = 0; k < nuovi.length; k += 200) {
    const rows = nuovi.slice(k, k + 200).map((url) => ({ url, source: detectSource(url), status: 'in_attesa' }));
    const { error } = await state.sb.from('items').insert(rows);
    if (error) return toast('Errore durante l\u2019import: ' + error.message, 6000);
  }
  toast(`Importati ${nuovi.length} contenuti. Il PC li analizza con calma (circa 20 al minuto) mentre Albo è aperto.`, 7000);
  await refresh();
}

// ---------- copia di sicurezza ----------

const blobToDataUrl = (b) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(b); });

// legge una tabella intera, a blocchi (il database ne dà al massimo 1000 per volta)
async function readAll(table, cols) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await state.sb.from(table).select(cols).order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

async function downloadBackup(withImages, onStep) {
  onStep('Leggo i contenuti…');
  const [contenuti, categorie, spesa] = await Promise.all([
    readAll('items', ITEM_COLS + ',extracted_text,descrizione_originale'), readAll('categories', 'id,name,keywords'), readAll('shopping_items', '*'),
  ]);
  const testa = JSON.stringify({ app: 'albo', versione: 1, creata: new Date().toISOString(), categorie, lista_spesa: spesa, contenuti });
  const parti = [testa.slice(0, -1), ',"immagini":{'];
  const paths = withImages ? contenuti.map((i) => i.image_path).filter(Boolean) : [];
  let fatte = 0, perse = 0, next = 0, prima = true;
  const lavora = async () => {
    while (next < paths.length) {
      const p = paths[next++];
      try {
        const { data, error } = await state.sb.storage.from(BUCKET).download(p);
        if (error) throw error;
        const url = await blobToDataUrl(data);
        parti.push((prima ? '' : ',') + JSON.stringify(p) + ':' + JSON.stringify(url));
        prima = false;
      } catch { perse++; }
      onStep(`Immagini: ${++fatte} di ${paths.length}…`);
    }
  };
  await Promise.all([1, 2, 3, 4].map(lavora));
  parti.push('}}');
  const blob = new Blob(parti, { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `albo-copia-${new Date().toLocaleDateString('sv-SE')}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return { contenuti: contenuti.length, immagini: paths.length - perse, perse, mb: blob.size / 1048576 };
}

// ---------- doppioni ----------

const titleWords = (t) => [...new Set((t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean))];
// Doppione = stesso link e stesso titolo, oppure un titolo che contiene tutte le parole dell'altro
// ("Adobe Photoshop" e "Adobe Photoshop 2025"). Un post con più ricette diverse non è un doppione.
export function findDuplicates(items) {
  const byUrl = new Map();
  for (const i of items) {
    if (!i.url || !i.title) continue;
    const k = i.url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '');
    byUrl.set(k, [...(byUrl.get(k) || []), i]);
  }
  const groups = [];
  for (const list of byUrl.values()) {
    const gs = [];
    for (const i of list) {
      const w = titleWords(i.title);
      const g = gs.find((x) => x.some((y) => { const v = titleWords(y.title); return w.every((a) => v.includes(a)) || v.every((a) => w.includes(a)); }));
      if (g) g.push(i); else gs.push([i]);
    }
    groups.push(...gs.filter((g) => g.length > 1));
  }
  return groups.sort((a, b) => a[0].title.localeCompare(b[0].title));
}

const origPost = (i) => (i.description || '').match(/Post originale:\s*(https?:\/\/\S+)/i)?.[1] || null;

function renderDups() {
  const groups = findDuplicates(state.all);
  $('#dups-info').textContent = groups.length
    ? `${groups.length} grupp${groups.length === 1 ? 'o' : 'i'} da controllare. Se sono contenuti diversi, lasciali come sono.`
    : 'Nessun doppione trovato.';
  $('#dups-list').innerHTML = groups.map((g) => `<section class="dup-group">
    <h3>${esc(g[0].title)} · ${g.length} copie</h3>
    <div class="dup-row">${g.map((i) => {
      const src = imgFor(i), post = origPost(i);
      const desc = (i.description || '').replace(/Post originale:\s*\S+/i, '').trim();
      const extra = [
        i.recipe && `Ricetta: ${i.recipe.ingredienti?.length || 0} ingredienti, ${i.recipe.passaggi?.length || 0} passaggi`,
        i.note && `Nota: ${i.note.slice(0, 120)}`,
        i.fatto && 'Segnato come fatto',
      ].filter(Boolean);
      return `<div class="dup-card" data-id="${i.id}">
        ${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
        <strong>${esc(i.title)}</strong>
        <div>${catPill(i.category_id)} <span class="muted">${fmtDate(i.created_at)}</span></div>
        ${desc ? `<p class="dup-desc">${esc(desc)}</p>` : ''}
        ${extra.map((x) => `<p><b>${esc(x)}</b></p>`).join('')}
        ${post ? `<a href="${esc(post)}" target="_blank" rel="noopener noreferrer">Vedi il post originale</a>` : ''}
        <div class="row"><button class="btn small-btn" data-dup="open" type="button">Apri</button>
        <button class="btn small-btn danger" data-dup="delete" type="button">Elimina</button></div>
      </div>`;
    }).join('')}</div>
  </section>`).join('');
}

async function openDups() {
  $('#dlg-more').close();
  await signImages(findDuplicates(state.all).flat());
  renderDups();
  $('#dlg-dups').showModal();
  $('#dlg-dups').scrollTop = 0;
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
    if (error) {
      $('#login-error').textContent = error.code === 'invalid_credentials' || /invalid login/i.test(error.message)
        ? 'Accesso non riuscito: email o password non corrispondono a quelle dell’utente creato in Supabase.'
        : 'Accesso non riuscito: ' + error.message;
      $('#login-error').hidden = false;
      return;
    }
    f.password.value = '';
    const pending = sessionStorage.getItem('albo-pending-share');
    sessionStorage.removeItem('albo-pending-share');
    let share = pending ? JSON.parse(pending) : null;
    if (share?.fromCache) share = await readSharedFromCache();
    if (share) handleShare(share); else enterApp();
  };

  $('#btn-logout').onclick = async () => { $('#dlg-more').close(); await state.sb.auth.signOut(); state.all = []; show('login'); };
  $('#btn-more').onclick = () => $('#dlg-more').showModal();
  $('#btn-dups').onclick = openDups;
  $('#dups-list').onclick = (e) => {
    const b = e.target.closest('[data-dup]'); if (!b) return;
    const i = findItem(b.closest('.dup-card').dataset.id); if (!i) return;
    if (b.dataset.dup === 'open') return openItem(i.id);
    deleteItem(i, `Eliminare definitivamente questa copia di “${i.title}”? Le altre copie restano.` +
      (origPost(i) ? ' Il link al suo post originale andrà perso.' : '') + (i.note ? ' Anche la sua nota andrà persa.' : ''));
  };
  $('#btn-backup').onclick = async (e) => {
    const b = e.target, testo = b.textContent;
    b.disabled = true;
    try {
      const r = await downloadBackup($('#backup-img').checked, (t) => { b.textContent = t; });
      toast(`Copia pronta: ${r.contenuti} contenuti e ${r.immagini} immagini (${r.mb.toFixed(1).replace('.', ',')} MB).` +
        (r.perse ? ` Immagini non lette: ${r.perse}.` : ''), 7000);
    } catch (err) { toast('Copia non riuscita: ' + (err.message || err), 6000); }
    b.disabled = false; b.textContent = testo;
  };
  const markFilters = () => $('#btn-filters').classList.toggle('on', !!(state.filterSource || state.filterDone));
  $('#btn-filters').onclick = () => $('#btn-filters').setAttribute('aria-expanded', $('#filters').classList.toggle('open'));
  $('#btn-map').onclick = () => openMap();
  $('#map').onclick = (e) => { const b = e.target.closest('[data-open]'); if (b) { $('#dlg-map').close(); openItem(b.dataset.open); } };
  $('#btn-shop').onclick = async () => { state.shop = []; renderShopping(); $('#dlg-shop').showModal(); await loadShopping(); renderShopping(); };
  $('#shop-form').onsubmit = async (e) => {
    e.preventDefault();
    const testo = e.target.testo.value.trim();
    if (!testo) return;
    const { data, error } = await state.sb.from('shopping_items').insert({ testo }).select().single();
    if (error) return toast('Errore: ' + error.message);
    state.shop.push(data); e.target.reset(); renderShopping();
  };
  $('#shop-list').onchange = async (e) => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const x = state.shop.find((y) => y.id === li.dataset.id);
    x.fatto = e.target.checked;
    await state.sb.from('shopping_items').update({ fatto: x.fatto }).eq('id', x.id);
  };
  $('#shop-list').onclick = async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const id = b.closest('li').dataset.id;
    await state.sb.from('shopping_items').delete().eq('id', id);
    state.shop = state.shop.filter((y) => y.id !== id); renderShopping();
  };
  $('#shop-clear-done').onclick = async () => {
    const ids = state.shop.filter((y) => y.fatto).map((y) => y.id);
    if (!ids.length) return;
    await state.sb.from('shopping_items').delete().in('id', ids);
    state.shop = state.shop.filter((y) => !y.fatto); renderShopping();
  };
  $('#shop-clear-all').onclick = async () => {
    if (!state.shop.length || !confirm('Svuotare tutta la lista della spesa?')) return;
    await state.sb.from('shopping_items').delete().in('id', state.shop.map((y) => y.id));
    state.shop = []; renderShopping();
  };
  $('#import-files').onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    $('#dlg-more').close();
    toast('Leggo il file…', 4000);
    try { await importFiles(files); } catch (err) { toast('Import non riuscito: ' + (err.message || err)); }
  };
  const bm = $('#bookmarklet');
  const base = location.origin + location.pathname;
  bm.href = `javascript:(function(){window.open('${base}?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title),'_blank')})()`;
  bm.onclick = (e) => { e.preventDefault(); toast('Trascina il pulsante nella barra dei preferiti, non cliccarlo qui.', 4000); };
  $('#filter-done').onchange = (e) => { state.filterDone = e.target.value; markFilters(); render(); };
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
    state.filterSub = null;
    $('#sub-chips').scrollLeft = 0;
    await runSearch(); render();
  };
  $('#sub-chips').onclick = (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    state.filterSub = b.dataset.sub === '*' ? null : b.dataset.sub;
    render();
  };
  $('#sort').onchange = (e) => { state.sort = e.target.value; render(); };
  $('#filter-source').onchange = async (e) => { state.filterSource = e.target.value; markFilters(); await runSearch(); render(); };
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
