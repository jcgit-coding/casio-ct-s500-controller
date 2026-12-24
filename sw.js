// ======================================================================
//  OFFLINE (v378). Registered as sw.js?<version> by update.js, so every new version installs its own copy.
//  Network first, saved copy when there is no signal (or it takes over 3 s). Not saved: GitHub API, YouTube,
//  and soundfont.sf2 (app.js already keeps it in IndexedDB).
// ======================================================================
const VERSION = location.search.slice(1);
const APP = 'casio-app-' + VERSION, DATA = 'casio-data';
const ROOT = new URL('./', location.href).pathname;
const BUNDLE = ROOT + 'library/offline-bundle.json'; // every song and trainer file: { path: text }
const DATA_FILES = ['library/index.json', 'library/lyrics-index.json', 'library/events.json', 'library/offline-bundle.json'].map(f => ROOT + f);
const WAIT = 3000;
let bundle = null;

async function saveFonts(cache, html) {
    for (const [, href] of html.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g)) {
        const url = href.replace(/&amp;/g, '&'), res = await fetch(url, { mode: 'cors' });
        if (!res.ok) continue;
        const css = await res.clone().text();
        await cache.put(url, res);
        await cache.addAll([...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]))]);
    }
}

// The page and exactly the files that page asks for: a mix of two versions is never saved.
async function saveApp() {
    const res = await fetch(ROOT + '?sw=' + Date.now(), { cache: 'no-store' });
    const html = await res.clone().text();
    if (!res.ok || !html.includes("var V='" + VERSION + "'")) throw new Error('published page is not ' + VERSION);
    const cache = await caches.open(APP);
    const files = [...html.matchAll(/(?:src|href)="([^":#]+)"/g)].map(m => m[1]);
    await cache.addAll([...new Set(files), 'spessasynth_lib.min.js', 'spessasynth_processor.min.js', 'smplr.min.js'].map(f => new Request(f, { cache: 'no-cache' })));
    await saveFonts(cache, html).catch(() => {});
    await cache.put(ROOT, res); // last: a saved page means everything above is saved
}

// 'no-cache' only downloads what changed since the last time.
async function saveData() {
    const cache = await caches.open(DATA);
    await Promise.all(DATA_FILES.map(async f => {
        const res = await fetch(f, { cache: 'no-cache' });
        if (res.ok) await cache.put(f, res);
    }));
    bundle = null;
}

self.addEventListener('install', e => {
    self.skipWaiting();
    e.waitUntil(saveApp().then(() => saveData().catch(() => {}))); // songs are retried from the page
});

self.addEventListener('activate', e => e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('casio-app-') && k !== APP) await caches.delete(k);
    await self.clients.claim();
})()));

async function fromBundle(path) {
    if (!bundle) {
        const res = await caches.match(BUNDLE);
        if (!res) return null;
        bundle = await res.json();
    }
    const text = bundle[decodeURIComponent(path.slice(ROOT.length))];
    return text === undefined ? null : new Response(text, { headers: { 'Content-Type': path.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8' } });
}

// saved(): the offline copy, or nothing. The late network answer is still stored for the next time.
function networkFirst(e, key, cacheName, saved) {
    const net = fetch(e.request).then(res => {
        if (res.ok && cacheName) { const copy = res.clone(); e.waitUntil(caches.open(cacheName).then(c => c.put(key, copy))); }
        return res;
    });
    e.waitUntil(net.catch(() => {}));
    const late = new Promise(done => setTimeout(done, WAIT));
    return (async () => {
        const res = await Promise.race([net.catch(() => null), late]);
        if (res) return res;
        return await saved() || net;
    })();
}

self.addEventListener('fetch', e => {
    if (e.request.method !== 'GET') return;
    const url = new URL(e.request.url);
    if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
        return e.respondWith(caches.match(url.href).then(r => r || fetch(e.request)));
    }
    if (url.origin !== location.origin || !url.pathname.startsWith(ROOT)) return;
    const path = url.pathname, rel = path.slice(ROOT.length);
    if (e.request.mode === 'navigate') {
        if (rel === '' || rel === 'index.html') e.respondWith(networkFirst(e, null, null, () => caches.match(ROOT, { cacheName: APP })));
        return;
    }
    if (/^(library|trainer)\//.test(rel)) {
        if (path === BUNDLE) return;
        return e.respondWith(networkFirst(e, path, DATA, async () => await caches.match(path, { cacheName: DATA }) || fromBundle(path)));
    }
    if (rel === '' || rel === 'soundfont.sf2') return; // update check, PC sound
    // App files carry their version in the address, so the saved copy is always the right one.
    e.respondWith(caches.match(e.request, { cacheName: APP }).then(r => r || fetch(e.request)));
});

self.addEventListener('message', e => { if (e.data === 'save-data') e.waitUntil(saveData().catch(() => {})); });
