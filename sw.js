// Rende Albo installabile e fa aprire subito l'interfaccia.
// I dati arrivano sempre freschi da Supabase: qui si conservano solo i file dell'app.
const CACHE = 'albo-v11';
const SHARE_CACHE = 'albo-share'; // condivisioni in arrivo dal menu Condividi
const FILES = ['./', './index.html', './style.css', './app.js', './config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Menu Condividi di Android: link, testo e immagini arrivano qui.
// Li parcheggio in una memoria temporanea e apro l'app, che li salva in Albo.
async function receiveShare(request) {
  const fd = await request.formData();
  const files = fd.getAll('immagini').filter((f) => f && typeof f !== 'string' && f.size > 0);
  await caches.delete(SHARE_CACHE);
  const cache = await caches.open(SHARE_CACHE);
  await cache.put('share-data', new Response(JSON.stringify({
    title: fd.get('title') || '', text: fd.get('text') || '', url: fd.get('url') || '', files: files.length,
  })));
  for (let i = 0; i < files.length; i++) {
    await cache.put('share-file-' + i, new Response(files[i], {
      headers: { 'content-type': files[i].type || 'image/jpeg', 'x-name': encodeURIComponent(files[i].name || 'immagine') },
    }));
  }
  return Response.redirect(new URL('./?condiviso=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/condividi')) { e.respondWith(receiveShare(e.request)); return; }
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase: sempre in rete
  // Prima la rete (così vedi subito gli aggiornamenti), poi la copia salvata se sei offline.
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // chiede sempre se c'è una versione nuova
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
