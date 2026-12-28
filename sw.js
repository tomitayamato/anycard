// オフラインでも動くようにファイルを保存しておく。
// オンラインのときは常に最新を取りに行き、取れなければ保存分を使う。
const CACHE = 'dokodemo-trump-v29';
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'assets/icon-180.png', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/df-logo.png', 'assets/howto-poster.jpg', 'assets/top-baba.webp', 'assets/top-memory.webp', 'assets/top-flip.webp',
  'assets/table-bg.webp', 'assets/table-bg-top.jpg', 'assets/cards/back.webp', 'assets/cards/JOKER.webp',
  ...['S', 'H', 'C', 'D'].flatMap(s => ['J', 'Q', 'K'].map(r => `assets/cards/${r}${s}.webp`)),
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // 動画は保存しない（大きいので、見るときにそのまま読みこむ）
  if (e.request.headers.has('range') || /\.mp4(\?|$)/.test(e.request.url)) return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
