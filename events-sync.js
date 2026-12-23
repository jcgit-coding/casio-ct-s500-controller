/* EVENTS SYNC (v388) -- library/events.json on GitHub is the shared copy of the events.
   Each device keeps the list it shows (casio_events) and the changes GitHub does not have yet (casio_events_ops).
   Only those changes are sent, applied to the newest copy, so an old list never overwrites a newer one.
   Reading needs no token; sharing changes needs the GitHub token of Presets. */
const EventsSync = (() => {
    const VIEW = 'casio_events', OPS = 'casio_events_ops';
    const read = k => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v : null; } catch (e) { return null; } };
    const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    const view = () => read(VIEW) || [], ops = () => read(OPS) || [];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const sid = s => s.id || s;
    let state = '', running = null, again = false, timer = 0, last = 0;

    // Every change can be applied twice, or to an event that is gone, without harm.
    function apply(events, list) {
        let out = JSON.parse(JSON.stringify(events));
        for (const o of list) {
            const e = out.find(x => x.id === o.evt);
            if (o.type === 'create' && !e) out.push(JSON.parse(JSON.stringify(o.event)));
            else if (o.type === 'delete') out = out.filter(x => x.id !== o.evt);
            else if (o.type === 'add' && e) { e.songs = e.songs || []; if (!e.songs.some(s => sid(s) === sid(o.song))) e.songs.push({ ...o.song }); }
            else if (o.type === 'remove' && e) e.songs = (e.songs || []).filter(s => sid(s) !== o.song);
        }
        return out;
    }
    // Changes the shared copy already has are done with.
    function prune(events) {
        let now = events;
        return ops().filter(o => { const next = apply(now, [o]), news = !same(next, now); now = next; return news; });
    }

    function show(events) {
        if (!same(events, view())) write(VIEW, events);
        if (EventsMgr.activeEventId && !events.some(e => e.id === EventsMgr.activeEventId)) { EventsMgr.activeEventId = null; syncLibUrl({ event: null }); }
        EventsMgr.render();
        RepertorioApp.paintEvent();
        Focus.paint();
    }

    // A change made here: seen at once, shared a moment later.
    function change(op) {
        const list = ops().map(o => (o.evt === op.evt ? { ...o, hold: undefined } : o));
        write(OPS, [...list, { ...op, key: Date.now() + '-' + Math.random().toString(36).slice(2, 8) }]);
        show(apply(view(), [op]));
        clearTimeout(timer);
        timer = setTimeout(sync, 2500); // several quick changes go together
        paint();
    }

    const api = () => `https://api.github.com/repos/${RepertoireSync.repoPath}/contents/library/events.json`;
    const fail = kind => Object.assign(new Error(kind), { kind });
    async function published() {
        const r = await fetch('library/events.json?v=' + Date.now(), { signal: AbortSignal.timeout(8000) });
        const events = r.ok ? await r.json() : null;
        if (!Array.isArray(events)) throw fail('error');
        return { events };
    }
    async function newest(pat) {
        const r = await fetch(api() + '?t=' + Date.now(), { cache: 'no-store', headers: { Authorization: `token ${pat}` }, signal: AbortSignal.timeout(8000) });
        if ([401, 403, 404].includes(r.status)) throw fail('token');
        if (!r.ok) throw fail('error');
        const d = await r.json(), events = JSON.parse(decodeURIComponent(escape(atob(d.content.replace(/\s/g, '')))));
        if (!Array.isArray(events)) throw fail('error');
        return { events, sha: d.sha };
    }
    // Returns false when someone else saved in between: read again and retry.
    async function send(pat, events, sha) {
        const content = btoa(unescape(encodeURIComponent(JSON.stringify(events, null, 2) + '\n')));
        const r = await fetch(api(), { method: 'PUT', headers: { Authorization: `token ${pat}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'chore(events): changes made in the app', content, sha }), signal: AbortSignal.timeout(15000) });
        if (r.status === 409 || r.status === 422) return false;
        if ([401, 403, 404].includes(r.status)) throw fail('token');
        if (!r.ok) throw fail('error');
        return true;
    }

    // First time with this version: keep what this device had. Events GitHub does not know stay here until they are shared or edited.
    function adopt(cloud) {
        if (read(OPS)) return;
        const list = [], clean = s => { if (typeof s === 'string') return s; const { added, ...rest } = s; return rest; };
        view().forEach(e => {
            if (!e.id) return;
            if (!cloud.some(c => c.id === e.id)) list.push({ type: 'create', evt: e.id, event: { ...e, songs: (e.songs || []).map(clean) }, hold: true, key: 'old-' + e.id });
            else (e.songs || []).filter(s => s.added).forEach(s => list.push({ type: 'add', evt: e.id, song: clean(s), key: 'old-' + e.id + sid(s) }));
        });
        write(OPS, list);
    }

    async function run() {
        const pat = ghPat();
        let kind = '';
        try {
            for (let i = 0; i < 4; i++) {
                let cloud;
                if (pat) {
                    try { cloud = await newest(pat); }
                    catch (e) { if (e.kind !== 'token') throw e; kind = 'token'; }
                }
                if (!cloud) cloud = await published(); // no token, or not a valid one: read only
                adopt(cloud.events);
                write(OPS, prune(cloud.events));
                const out = cloud.sha ? ops().filter(o => !o.hold) : [];
                if (out.length) {
                    const next = apply(cloud.events, out);
                    if (!same(next, cloud.events) && !await send(pat, next, cloud.sha)) { kind = 'error'; continue; }
                    const sent = new Set(out.map(o => o.key));
                    write(OPS, ops().filter(o => !sent.has(o.key))); // what was changed meanwhile stays
                    cloud.events = next;
                    kind = '';
                }
                show(apply(cloud.events, ops()));
                break;
            }
            state = kind || (pat ? 'ok' : 'read');
        } catch (e) {
            state = e.kind || 'offline';
            console.warn('Events sync:', e.message);
            if (!view().length) await published().then(c => show(apply(c.events, ops()))).catch(() => {});
        }
    }
    function sync() {
        clearTimeout(timer);
        if (running) { again = true; return running; }
        last = Date.now(); state = 'busy'; paint();
        running = run().finally(() => { running = null; paint(); if (again) { again = false; sync(); } });
        return running;
    }

    function paint() {
        const b = document.getElementById('lib-evt-sync');
        if (!b) return;
        const n = ops().filter(o => !o.hold).length, some = `${n} ${n === 1 ? 'change' : 'changes'}`;
        b.textContent = state === 'busy' ? 'Syncing events…'
            : state === 'token' ? `GitHub did not accept the token${n ? `: ${some} not shared` : ''}. Check it in Settings`
            : state === 'offline' ? `No internet${n ? `: ${some} waiting` : ''}. Tap to retry`
            : state === 'error' ? `Could not sync${n ? ` ${some}` : ''}. Tap to retry`
            : n && !ghPat() ? `${some} only on this device. Add your GitHub token in Settings to share`
            : n ? `${some} waiting…` : state === 'ok' ? 'Events synced ✓' : 'Events up to date';
        b.classList.toggle('warn', state === 'token' || state === 'error' || (n > 0 && !ghPat()));
    }

    const held = id => ops().some(o => o.hold && o.evt === id);
    function share(id) { write(OPS, ops().map(o => (o.evt === id ? { ...o, hold: undefined } : o))); EventsMgr.render(); return sync(); }

    async function init() {
        document.getElementById('lib-evt-sync').addEventListener('click', sync);
        window.addEventListener('online', sync);
        document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 30000) sync(); });
        const asked = new URLSearchParams(location.search).get('event'), first = sync();
        if (!view().length || (asked && !view().some(e => e.id === asked))) await first; // otherwise the saved list opens at once
    }
    return { init, sync, change, held, share, view };
})();
