// ======================================================================
//  MIXER VIEW (v369): three layer strips + one shared tone browser.
//  View only: the hidden #list-<part> selects stay the engine, so tone changes keep the same
//  Program Change -> profile -> pitch path as always. State lives in app.js / eq.js.
// ======================================================================
const Mixer = (() => {
    const PARTS = ['U1', 'U2', 'L'];
    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v.filter(Number.isInteger) : d; } catch (e) { return d; } };
    const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

    let tones = [], byId = new Map(), ready = false, queued = false;
    let favs = load('casioToneFavs', []), recent = load('casioToneRecent', []);
    let cat = 'PIANO', filter = '', query = '';
    // Mute / solo are live state: never saved, never written to eqState (the real volume is kept there).
    const muted = { U1: false, U2: false, L: false };
    let solo = '';

    const silenced = part => muted[part] || (solo !== '' && solo !== part);
    // Every CC7 on its way out goes through here, so profiles and tone changes cannot undo a mute.
    const gate = (part, v) => silenced(part) ? 0 : v;
    const volume = part => eqState[part][7] ?? 100;
    const sendVolumes = () => PARTS.forEach(p => sendCC(p, 7, volume(p)));

    // Volume moved on the keyboard. Returns false when it must be ignored (our own 0 coming back).
    function externalVolume(part, v) {
        if (!silenced(part)) return true;
        if (v === 0) return false;
        muted[part] = false;
        if (solo) { solo = ''; PARTS.forEach(p => { if (p !== part) sendCC(p, 7, volume(p)); }); }
        refresh();
        return true;
    }

    // Hand-made volume from any slider (Mixer or Virtual).
    function setVolume(part, v) {
        if (v === volume(part)) return; // programmatic echo (Android)
        eqState[part][7] = v;
        markVolumeManual(part, v);
        sendCC(part, 7, v);
    }

    function assign(part, id, quiet) {
        const list = $('list-' + part), find = () => [...list.options].findIndex(o => JSON.parse(o.value).id === id);
        let i = find();
        if (i < 0) { // the engine list may still be filtered by a preset
            const s = window.toneSearch[part].searchEl;
            s.value = ''; s.dispatchEvent(new Event('input')); i = find();
        }
        if (i < 0) return;
        list.selectedIndex = i;
        list.dispatchEvent(new Event('change'));
        switchEQ(part);
        if (quiet) return refresh(); // Virtual scenes do not fill the recents
        recent = [id, ...recent.filter(x => x !== id)].slice(0, 24);
        store('casioToneRecent', recent);
        if (filter === 'rec') renderList(); else refresh();
    }
    function step(part, dir) {
        const i = tones.findIndex(t => t.id === currentTone[part]?.id);
        assign(part, tones[(i + dir + tones.length) % tones.length].id);
    }

    function visible() {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length) return tones.filter(t => words.every(w => t.text.includes(w)));
        if (filter) return (filter === 'fav' ? favs : recent).map(id => byId.get(id)).filter(Boolean);
        return cat ? tones.filter(t => t.category === cat) : tones;
    }

    function renderList(top) {
        const rows = visible(), showCat = !!query.trim() || !!filter || !cat;
        const empty = query.trim() ? 'Ningún tono coincide. Prueba otra palabra.'
            : filter === 'fav' ? 'Aún no tienes favoritos. Toca la estrella de un tono para guardarlo.'
            : 'Aún no hay tonos recientes. Aparecerán aquí cuando cambies de tono.';
        $('mxCount').textContent = rows.length + (rows.length === 1 ? ' tono' : ' tonos');
        $('mxList').innerHTML = rows.map(t => `<div class="mx-row" data-id="${t.id}">
            <button type="button" class="mx-star" data-fav aria-label="Favorito: ${esc(t.name)}"><span class="material-symbols-outlined" aria-hidden="true">star</span></button>
            <button type="button" class="mx-name" data-load><span class="mx-num">${t.id}</span> ${esc(t.name)}${showCat ? `<small>${esc(t.category)}</small>` : ''}</button>
            ${PARTS.map(p => `<button type="button" class="mx-as mx-${p}" data-part="${p}" aria-label="Cargar ${esc(t.name)} en ${p}">${p}</button>`).join('')}
        </div>`).join('') || `<p class="mx-empty">${empty}</p>`;
        if (top) $('mxList').scrollTop = 0;
        paint();
    }

    function paint() {
        PARTS.forEach(p => {
            const card = $('card-' + p), t = currentTone[p], on = activePart === p, v = volume(p);
            card.classList.toggle('mx-armed', on);
            const badge = card.querySelector('.mx-badge');
            badge.classList.toggle('on', on); badge.setAttribute('aria-pressed', on);
            card.querySelector('.mx-tone').textContent = t ? t.text : '—';
            card.querySelector('.mx-cat').textContent = byId.get(t?.id)?.category || '';
            const r = card.querySelector('input'); if (Number(r.value) !== v) r.value = v;
            r.style.setProperty('--p', (v / 1.27) + '%');
            card.querySelector('.mx-val').textContent = v;
            [['mute', muted[p]], ['solo', solo === p]].forEach(([a, s]) => { const b = card.querySelector(`[data-act="${a}"]`); b.classList.toggle('on', s); b.setAttribute('aria-pressed', s); });
            card.classList.toggle('mx-silent', silenced(p));
        });
        const armed = $('mxArmed'); armed.textContent = activePart; armed.className = 'mx-' + activePart;
        $('mxList').querySelectorAll('.mx-row').forEach(row => {
            const id = Number(row.dataset.id), f = favs.includes(id), s = row.querySelector('.mx-star');
            s.classList.toggle('on', f); s.setAttribute('aria-pressed', f);
            row.querySelectorAll('.mx-as').forEach(b => { const on = currentTone[b.dataset.part]?.id === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        });
        const q = !!query.trim();
        document.querySelectorAll('#mxCats button').forEach(b => { const on = !q && !filter && b.dataset.cat === cat; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        document.querySelectorAll('[data-mxfilter]').forEach(b => { const on = !q && filter === b.dataset.mxfilter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    }
    // Coalesced repaint: app.js / eq.js call it on every tone, volume or part change.
    function refresh() {
        Virtual.refresh();
        if (!ready || queued) return;
        queued = true;
        Promise.resolve().then(() => { queued = false; paint(); });
    }

    function init() {
        tones = window.toneSearch.U1.allTones.map(t => ({ ...t, text: (t.id + ' ' + t.name + ' ' + t.category).toLowerCase() }));
        byId = new Map(tones.map(t => [t.id, t]));
        const counts = new Map();
        tones.forEach(t => counts.set(t.category, (counts.get(t.category) || 0) + 1));
        $('mxLayers').innerHTML = PARTS.map(p => `<div class="mx-layer mx-${p}" id="card-${p}" data-part="${p}">
            <div class="mx-head"><button type="button" class="mx-badge" data-act="arm" aria-label="Elegir tonos para ${p}">${p}</button>
            <div class="mx-title"><div class="mx-tone"></div><div class="mx-cat"></div></div></div>
            <div class="mx-ctl"><label class="mx-vol">Vol <input type="range" id="mxVol-${p}" min="0" max="127" aria-label="Volumen ${p}"><b class="mx-val"></b></label>
            <div class="mx-btns"><button type="button" data-act="prev" aria-label="Tono anterior en ${p}"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span></button><button type="button" data-act="next" aria-label="Tono siguiente en ${p}"><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button><button type="button" data-act="mute">Mute</button><button type="button" data-act="solo">Solo</button><button type="button" data-act="eq">EQ</button></div></div>
        </div>`).join('');
        $('mxCats').innerHTML = [['', 'Todos', tones.length], ...[...counts].map(([c, n]) => [c, c, n])]
            .map(([k, l, n]) => `<button type="button" data-cat="${esc(k)}"><span>${esc(l)}</span><span>${n}</span></button>`).join('');

        $('mxLayers').addEventListener('click', e => {
            const p = e.target.closest('.mx-layer')?.dataset.part;
            if (!p || e.target.closest('.mx-vol')) return;
            const act = e.target.closest('[data-act]')?.dataset.act || 'arm';
            if (act === 'prev') step(p, -1);
            else if (act === 'next') step(p, 1);
            else if (act === 'mute') { muted[p] = !muted[p]; sendVolumes(); refresh(); }
            else if (act === 'solo') { solo = solo === p ? '' : p; sendVolumes(); refresh(); }
            else {
                switchEQ(p);
                if (act === 'eq') document.querySelector('.eq-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
        PARTS.forEach(p => {
            const r = $('mxVol-' + p);
            r.addEventListener('input', () => setVolume(p, Number(r.value)));
            r.addEventListener('change', () => saveAppState());
        });
        $('mxList').addEventListener('click', e => {
            const row = e.target.closest('.mx-row'), b = e.target.closest('button');
            if (!row || !b) return;
            const id = Number(row.dataset.id);
            if ('fav' in b.dataset) {
                favs = favs.includes(id) ? favs.filter(x => x !== id) : [...favs, id];
                store('casioToneFavs', favs);
                if (filter === 'fav' && !query.trim()) renderList(); else refresh();
            } else assign(b.dataset.part || activePart, id);
        });
        const clearSearch = () => { query = ''; $('mxSearch').value = ''; };
        $('mxCats').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cat = b.dataset.cat; filter = ''; clearSearch(); renderList(true); });
        document.querySelectorAll('[data-mxfilter]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.mxfilter; filter = !query.trim() && filter === k ? '' : k; clearSearch(); renderList(true); }));
        $('mxSearch').addEventListener('input', e => { query = e.target.value; renderList(true); });
        // Do not leave the keyboard silent if the page is closed with a part muted.
        window.addEventListener('pagehide', () => { if (solo || PARTS.some(p => muted[p])) { solo = ''; PARTS.forEach(p => { muted[p] = false; }); sendVolumes(); refresh(); } });
        ready = true;
        renderList();
    }
    return { init, refresh, gate, externalVolume, assign, setVolume };
})();
