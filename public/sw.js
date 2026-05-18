// Willgram Service Worker
// 軽量実装: 静的アセットだけキャッシュ。API/HTML は常にネットワーク優先（古いデータ表示を避ける）

const CACHE = 'willgram-v1';
const STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/icon.svg',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC_ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  // 古いキャッシュ削除
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // APIと認証関連は絶対にキャッシュしない
  if (url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/auth/') ||
      url.pathname.startsWith('/oauth/')) {
    return; // デフォルト挙動（ネットワーク直）
  }
  // HTMLはネットワーク優先（更新を即反映）、失敗時はキャッシュにフォールバック
  if (e.request.mode === 'navigate' || (e.request.method === 'GET' && url.pathname.endsWith('.html'))) {
    e.respondWith(
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  // 静的アセット（svg/css等）はキャッシュ優先
  if (e.request.method === 'GET' && (url.pathname.endsWith('.svg') || url.pathname.endsWith('.css') || url.pathname.endsWith('.webmanifest'))) {
    e.respondWith(
      caches.match(e.request).then(cached =>
        cached || fetch(e.request).then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
          return res;
        })
      )
    );
  }
});
