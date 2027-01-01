// Service worker of the web app (iPhone, iPad): keeps the app's files on the device (it starts without network,
// and a new version comes only with a new release: scripts/build-web.mjs writes the version below), and plays the
// logo service that Logos.java is on Android (logo?src=…&src=…: the first source with a picture wins).
'use strict';

const VERSION = '115-a38f9de1b53e';
const SHELL = `shell-${VERSION}`;
const LOGOS = 'logos-1';
const FILES = ['./', 'index.html', 'app.js', 'style.css', 'check.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
/** Same hosts as Logos.java. */
const LOGO_HOSTS = new Set([
  'raw.githubusercontent.com',
  'token-icons.llamao.fi',
  'icons.llamao.fi',
  'assets.relay.link',
  'coin-images.coingecko.com',
  'assets.coingecko.com',
  'static.datapi.jup.ag',
]);
const MAX_LOGO_BYTES = 400 * 1024;
const LOGO_DAYS = 30;
/** Pictures of NFTs (bild?src=…), as Pictures.java has them: from the two gateways, made small, the last ones kept. */
const PICTURES = 'bilder-1';
const PICTURE_HOSTS = new Set(['ipfs.filebase.io', 'arweave.net']);
const MAX_PICTURE_BYTES = 24 * 1024 * 1024;
const PICTURE_SIZE = 640;
const KEEP_PICTURES = 300;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('shell-') && key !== SHELL).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// "Jetzt aktualisieren" in the app: the new version takes over at once
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope);
  const path = url.pathname.startsWith(scope.pathname) ? url.pathname.slice(scope.pathname.length) : undefined;
  if (path === undefined) return;
  if (path === 'logo') {
    event.respondWith(logo(url));
    return;
  }
  if (path === 'bild') {
    event.respondWith(picture(url));
    return;
  }
  // version.json always from the network: it says whether there is a new version
  if (path === 'version.json') return;
  event.respondWith(
    caches.open(SHELL).then(async (cache) => {
      const hit = await cache.match(request, { ignoreSearch: true });
      if (hit) return hit;
      if (request.mode === 'navigate') {
        const page = await cache.match('index.html');
        if (page) return page;
      }
      return fetch(request);
    }),
  );
});

async function logo(url) {
  const cache = await caches.open(LOGOS);
  const hit = await cache.match(url.href);
  if (hit) {
    const at = Number(hit.headers.get('x-saved-at') || 0);
    if (Date.now() - at < LOGO_DAYS * 86_400_000) return hit;
  }
  for (const source of url.searchParams.getAll('src')) {
    let target;
    try {
      target = new URL(source);
    } catch {
      continue;
    }
    if (target.protocol !== 'https:' || !LOGO_HOSTS.has(target.hostname)) continue;
    try {
      const response = await fetch(target.href, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
      const type = response.headers.get('content-type') || '';
      if (!response.ok || !type.startsWith('image/')) continue;
      const body = await response.arrayBuffer();
      if (body.byteLength > MAX_LOGO_BYTES) continue;
      const kept = new Response(body, { headers: { 'content-type': type, 'x-saved-at': String(Date.now()) } });
      await cache.put(url.href, kept.clone());
      return kept;
    } catch {
      // a host without CORS: the picture as it is (not checked, not kept; the browser's own cache keeps it)
      try {
        const opaque = await fetch(target.href, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (opaque.type === 'opaque') return opaque;
      } catch {
        // the next source
      }
    }
  }
  return new Response('', { status: 404 });
}

async function picture(url) {
  const missing = new Response('', { status: 404 });
  const cache = await caches.open(PICTURES);
  const hit = await cache.match(url.href);
  if (hit) return hit;
  let target;
  try {
    target = new URL(url.searchParams.get('src') || '');
  } catch {
    return missing;
  }
  if (target.protocol !== 'https:' || target.port || !PICTURE_HOSTS.has(target.hostname)) return missing;
  try {
    const response = await fetch(target.href, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    const type = (response.headers.get('content-type') || '').split(';')[0].trim();
    if (!response.ok || /^(?:video|audio|text)\//.test(type)) return missing;
    const whole = await response.blob();
    if (!whole.size || whole.size > MAX_PICTURE_BYTES) return missing;
    const small = await smaller(whole, type);
    if (!small) return missing;
    const kept = new Response(small, { headers: { 'content-type': small.type } });
    await cache.put(url.href, kept.clone());
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP_PICTURES)).map((key) => cache.delete(key)));
    return kept;
  } catch {
    return missing;
  }
}

/** The picture in the size the page shows; as it is where this browser cannot (a drawing, an old Safari). */
async function smaller(blob, type) {
  if (type === 'image/svg+xml') return blob.type === type ? blob : new Blob([blob], { type });
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return type.startsWith('image/') ? blob : undefined;
  const bitmap = await createImageBitmap(blob);
  const by = Math.min(1, PICTURE_SIZE / Math.min(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * by)), Math.max(1, Math.round(bitmap.height * by)));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
}
