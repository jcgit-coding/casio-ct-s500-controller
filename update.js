// ======================================================================
//  APP UPDATE (v376): compares this page's version (V, in index.html) with the published one.
//  Just opened and untouched: reloads by itself. Already in use: only lights up the Update button,
//  so a push never reloads the app in the middle of a song.
//  With no new version the button is Reset app: it reloads this one (v383, replaces pulling down to refresh).
// ======================================================================
const AppUpdate = (() => {
    const num = v => Number(String(v).replace(/\D/g, ''));
    const btn = document.getElementById('btnUpdate');
    let latest = V, touched = false, timer;
    ['pointerdown', 'keydown'].forEach(e => window.addEventListener(e, () => { touched = true; }, { once: true, capture: true }));

    const isNew = () => num(latest) > num(V);
    function paint(msg) {
        clearTimeout(timer);
        btn.textContent = msg || (isNew() ? 'Update to ' + latest : 'Reset app');
        btn.title = isNew() ? 'Load the new version' : 'Restart the app. If there is a new version, it loads that one';
        btn.classList.toggle('btn-primary', !msg && isNew());
        if (msg) timer = setTimeout(paint, 2500);
    }
    // A new address skips the browser's 10-minute copy of the page.
    function reload() {
        const u = new URL(location.href);
        u.searchParams.set('v', latest);
        u.searchParams.set('t', Date.now());
        location.replace(u.toString());
    }
    // Resolves to false when the published version could not be read.
    async function check() {
        try {
            const r = await fetch(location.pathname + '?u=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(4000) });
            const m = r.ok && (await r.text()).match(/var V='(v\d+)'/);
            if (!m) return false;
            latest = m[1];
            return true;
        } catch (e) { return false; }
    }
    async function auto() {
        if (document.hidden || !await check()) return;
        const tried = sessionStorage.getItem('casioUpdateTried') === latest; // never loop if the old page comes back
        if (isNew() && !touched && !tried && performance.now() < 15000) {
            sessionStorage.setItem('casioUpdateTried', latest);
            return reload();
        }
        paint();
    }
    btn.addEventListener('click', async () => {
        if (!isNew()) { paint('Checking…'); await check(); }
        reload(); // the new version if there is one, this same one if not (also without internet)
    });
    document.addEventListener('visibilitychange', auto);
    setInterval(auto, 5 * 60 * 1000);
    auto();

    // Offline copy (sw.js): saved after every update; the label says when it is complete.
    const label = document.getElementById('offlineState');
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const saved = async () => !!await caches.match(new URL('./', location.href).pathname, { cacheName: 'casio-app-' + V });
    const songs = async () => !!await caches.match(new URL('library/offline-bundle.json', location.href).pathname, { cacheName: 'casio-data' });
    async function offline() {
        // Local tests always want the files on disk; add ?sw to try it there.
        const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
        if (!('serviceWorker' in navigator) || (local && !new URLSearchParams(location.search).has('sw'))) return;
        try {
            await navigator.serviceWorker.register('sw.js?' + V);
            navigator.storage?.persist?.(); // ask the browser not to clear it when space is low
            for (let i = 0; i < 60; i++) {
                if (await saved()) {
                    if (i === 0 || !await songs()) (await navigator.serviceWorker.ready).active?.postMessage('save-data'); // new songs
                    if (await songs()) { label.textContent = 'Offline ready'; return; }
                }
                label.textContent = 'Saving for offline…';
                await wait(2000);
            }
        } catch (e) { console.warn('Offline copy:', e); }
        label.textContent = 'Not saved for offline';
    }
    offline();
    return { check, auto };
})();
