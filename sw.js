// Service Worker: App-Shell offline.
// Strategie: stale-while-revalidate — sofort aus dem Cache antworten, im
// Hintergrund aktualisieren (Änderungen greifen beim nächsten Start).
// Supabase-Aufrufe werden nie gecacht; die Aufnahmen liegen in `audio-v1`
// (füllt js/audio.js) und überleben jedes Update.
const VERSION = 'lernen-v48';

const SHELL = [
  '.', 'index.html', 'manifest.json', 'icon.svg', 'favicon.ico',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  // Jede Datei aus js/ muss hier stehen, sonst fehlt sie offline —
  // tests/logik.test.mjs prüft das.
  'js/app.js', 'js/audio.js', 'js/config.js', 'js/daten.js', 'js/freischalten.js', 'js/html.js',
  'js/info.js', 'js/karte.js', 'js/lernen.js', 'js/pruefen.js', 'js/quellen.js', 'js/sitzung.js', 'js/sprachen.js',
  'js/srs.js', 'js/supabase.js', 'js/zhuyin.js', 'js/gespraeche.js', 'js/statistik.js', 'js/widgets.js', 'js/itemseite.js',
  'js/dialoge.js', 'js/fragen.js', 'js/hoeren.js', 'js/hoerlogik.js',
  'data/mandarin/dialoge.json', 'data/mandarin/hoeren.json',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'audio-v1').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.endsWith('supabase.co')) return;
  e.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(e.request);
      const netz = fetch(e.request)
        .then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; })
        .catch(() => cached);
      return cached || netz;
    })
  );
});
