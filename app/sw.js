// app/sw.js
// ネットが切れても、レジの画面を開けるようにする部品（ファイルをiPadにとっておく）
const CACHE = 'regi-v1.2.2';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'printer.js', 'xlsx.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// まずネットから新しいものを取り（ブラウザの一時保存は使わず毎回確かめる）、取れなければとっておいたものを使う
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
