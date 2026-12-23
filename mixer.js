// ======================================================================
//  MIXER VIEW (v369): three layer strips + one shared tone browser.
//  View only: the hidden #list-<part> selects stay the engine, so tone changes keep the same
//  Program Change -> profile -> pitch path as always. State lives in app.js / eq.js.
// ======================================================================
const Mixer = (() => {
    const PARTS = ['U1', 'U2', 'L'];
    // Quick searches: [button, words]; '|' means any of the words, in the tone name or its category.
    const QUICK = [['Piano'], ['Organ'], ['Accordion'], ['Guitar'], ['Strings', 'string'], ['Brass'], ['Sax'], ['Reed'], ['Pipe'], ['Choir'], ['Pad'], ['Lead'], ['Bass'], ['Clavi'],
        ['Perc', 'vib|marimba|xylophone|celesta|glockenspiel|bell'], ['Harp'], ['EDM'], ['World', 'indian|indonesian|arabic|chinese|brazilian|ethnic'], ['Pop'], ['Rock'], ['Solo'], ['Adv']];
    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v.filter(Number.isInteger) : d; } catch (e) { return d; } };
    const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

    let tones = [], byId = new Map(), ready = false, queued = false;
    let favs = load('casioToneFavs', []), recent = load('casioToneRecent', []);
    let cat = 'PIANO', filter = '', query = '', quick = '', tab = 'tones', swapping = false;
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

    // Hand-made volume from the slider.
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
    // A tone is on one layer at a time: picking it for another layer swaps both layers. Presets and scenes load as saved.
    const usedBy = (id, part) => PARTS.find(p => p !== part && currentTone[p]?.id === id);
    function step(part, dir) {
        let i = tones.findIndex(t => t.id === currentTone[part]?.id);
        do i = (i + dir + tones.length) % tones.length; while (usedBy(tones[i].id, part));
        assign(part, tones[i].id);
    }

    // Two layers trade tones (a changes first); each tone brings its own EQ and volume, mute and solo stay on the layer.
    function swap(a, b) {
        const state = p => ({ id: currentTone[p]?.id, vol: volume(p), manual: volManual[p] }), A = state(a), B = state(b);
        if (swapping || !A.id || !B.id || A.id === B.id) return;
        const put = (part, t) => {
            const chosen = activePart;
            assign(part, t.id, true);
            eqState[part][7] = t.vol; // its profile sets it again, unless it was moved by hand
            if (t.manual) { markVolumeManual(part, t.vol); sendCC(part, 7, t.vol); }
            switchEQ(chosen);
        };
        swapping = true;
        put(a, B);
        // Second tone a moment later: two tone changes at once overflow the Casio's MIDI buffer.
        setTimeout(() => {
            swapping = false;
            if (currentTone[b]?.id === B.id) put(b, A); // unless another tone was chosen meanwhile
            refresh();
        }, 400);
    }

    // Load a tone from the list. Already on another layer: it moves here and that layer takes ours.
    function pick(part, id) {
        const from = currentTone[part]?.id !== id && usedBy(id, part);
        if (!from) return assign(part, id);
        switchEQ(part);
        swap(part, from);
    }

    function visible() {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length) return tones.filter(t => words.every(w => t.text.includes(w)));
        if (quick) return tones.filter(t => quick.split('|').some(w => (t.name + ' ' + t.category).toLowerCase().includes(w)));
        if (filter) return (filter === 'fav' ? favs : recent).map(id => byId.get(id)).filter(Boolean);
        return cat ? tones.filter(t => t.category === cat) : tones;
    }

    function renderList(top) {
        const rows = visible(), showCat = !!query.trim() || !!quick || !!filter || !cat;
        const empty = query.trim() ? 'No tones match. Try another word.'
            : filter === 'fav' ? 'No favorites yet. Tap the star on a tone to save it.'
            : 'No recent tones yet. They will appear here when you change tones.';
        $('mxCount').textContent = rows.length + (rows.length === 1 ? ' tone' : ' tones');
        $('mxList').innerHTML = rows.map(t => `<div class="mx-row" data-id="${t.id}">
            <button type="button" class="mx-star" data-fav aria-label="Favorite: ${esc(t.name)}"><span class="material-symbols-outlined" aria-hidden="true">star</span></button>
            <button type="button" class="mx-name" data-load><span class="mx-num">${Virtual.isVirtual(t.id) ? 'V' : t.id}</span> ${esc(t.name)}${showCat ? `<small>${esc(t.category)}</small>` : ''}<small class="mx-used"></small></button>
            ${PARTS.map(p => `<button type="button" class="mx-as mx-${p}" data-part="${p}" aria-label="Load ${esc(t.name)} on ${p}">${p}</button>`).join('')}
        </div>`).join('') || `<p class="mx-empty">${empty}</p>`;
        if (top) $('mxList').scrollTop = 0;
        paint();
    }

    // Tones | EQ share the space under the layers; opening one never changes the sound.
    function showTab(t) { tab = t; paint(); }

    function paint() {
        const eq = tab === 'eq';
        $('mxPanel').className = 'mx-browser mx-' + activePart;
        [['mxTabTones', !eq], ['mxTabEq', eq]].forEach(([id, on]) => { const b = $(id); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
        $('mxTabEq').textContent = 'EQ · ' + activePart;
        $('mxTones').hidden = $('mxToolTones').hidden = eq;
        $('mxEq').hidden = $('mxToolEq').hidden = !eq;
        paintEq();
        PARTS.forEach(p => {
            const card = $('card-' + p), t = currentTone[p], on = activePart === p, v = volume(p);
            card.classList.toggle('mx-armed', on);
            card.querySelector('.mx-tone').textContent = t ? t.text : '—';
            card.querySelector('.mx-cat').textContent = !Virtual.owns(p) ? byId.get(t?.id)?.category || '' : 'VIRTUAL · ' + Virtual.status(p);
            const r = card.querySelector('input'); if (Number(r.value) !== v) r.value = v;
            r.style.setProperty('--p', (v / 1.27) + '%');
            card.querySelector('.mx-val').textContent = v;
            card.querySelectorAll('[data-to]').forEach(b => { b.disabled = b.dataset.to !== p && (swapping || !t || t.id === currentTone[b.dataset.to]?.id); });
            [['mute', muted[p]], ['solo', solo === p], ['eq', eq && on]].forEach(([a, s]) => { const b = card.querySelector(`[data-act="${a}"]`); b.classList.toggle('on', s); b.setAttribute('aria-pressed', s); });
            card.classList.toggle('mx-silent', silenced(p));
        });
        if (eq) return; // the tone list is repainted when its tab opens
        const armed = $('mxArmed'); armed.textContent = activePart; armed.className = 'mx-' + activePart;
        $('mxList').querySelectorAll('.mx-row').forEach(row => {
            const id = Number(row.dataset.id), f = favs.includes(id), s = row.querySelector('.mx-star');
            s.classList.toggle('on', f); s.setAttribute('aria-pressed', f);
            row.querySelectorAll('.mx-as').forEach(b => { const on = currentTone[b.dataset.part]?.id === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
            const used = PARTS.filter(p => currentTone[p]?.id === id);
            row.querySelector('.mx-used').textContent = used.length ? 'In use on ' + used.join(', ') : '';
        });
        const q = !!query.trim();
        document.querySelectorAll('#mxCats button').forEach(b => { const on = !q && !quick && !filter && b.dataset.cat === cat; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        document.querySelectorAll('[data-mxfilter]').forEach(b => { const on = !q && filter === b.dataset.mxfilter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        document.querySelectorAll('#mxQuick button').forEach(b => { const on = !q && quick === b.dataset.q; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    }
    // Coalesced repaint: app.js / eq.js call it on every tone, volume or part change.
    function refresh() {
        Virtual.refresh();
        refreshPresets();
        if (!ready || queued) return;
        queued = true;
        Promise.resolve().then(() => { queued = false; paint(); });
    }

    // Reads the tone list, again when the player adds or removes a sound file.
    function loadTones() {
        tones = window.toneSearch.U1.allTones.map(t => ({ ...t, text: (t.id + ' ' + t.name + ' ' + t.category).toLowerCase() }));
        byId = new Map(tones.map(t => [t.id, t]));
        const counts = new Map();
        tones.forEach(t => counts.set(t.category, (counts.get(t.category) || 0) + 1));
        $('mxCats').innerHTML = [['', 'All', tones.length], ...(counts.has('VIRTUAL') ? [['VIRTUAL', 'VIRTUAL', counts.get('VIRTUAL')]] : []), ...[...counts].filter(([c]) => c !== 'VIRTUAL').map(([c, n]) => [c, c, n])]
            .map(([k, l, n]) => `<button type="button" data-cat="${esc(k)}"><span>${esc(l)}</span><span>${n}</span></button>`).join('');
    }
    function reload() {
        if (!ready) return;
        const all = window.toneSearch.U1.allTones; // one list, shared by the three layers
        all.splice(0, all.length, ...all.filter(t => t.category !== 'VIRTUAL'), ...Virtual.tones);
        loadTones();
        if (cat && !tones.some(t => t.category === cat)) cat = 'PIANO';
        renderList();
    }

    function init() {
        loadTones();
        $('mxLayers').innerHTML = PARTS.map(p => `<div class="mx-layer mx-${p}" id="card-${p}" data-part="${p}">
            <div class="mx-head"><div class="mx-move" role="group" aria-label="Layer of this tone">${PARTS.map(x => x === p ? `<button type="button" class="on" data-act="arm" data-to="${x}" aria-label="On ${x}. Choose tones for ${x}">${x}</button>` : `<button type="button" data-act="swap" data-to="${x}" title="Move this tone to ${x} (swaps ${p} and ${x})" aria-label="Move this tone to ${x}">${x}</button>`).join('')}</div>
            <div class="mx-title"><div class="mx-tone"></div><div class="mx-cat"></div></div></div>
            <div class="mx-ctl"><label class="mx-vol">Vol <input type="range" id="mxVol-${p}" min="0" max="127" aria-label="${p} volume"><b class="mx-val"></b></label>
            <div class="mx-btns"><button type="button" data-act="prev" aria-label="Previous tone on ${p}"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span></button><button type="button" data-act="next" aria-label="Next tone on ${p}"><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button><button type="button" data-act="mute">Mute</button><button type="button" data-act="solo">Solo</button><button type="button" data-act="eq">EQ</button></div></div>
        </div>`).join('');
        $('mxQuick').innerHTML = QUICK.map(([l, w]) => `<button type="button" data-q="${w || l.toLowerCase()}">${l}</button>`).join('');

        $('mxLayers').addEventListener('click', e => {
            const p = e.target.closest('.mx-layer')?.dataset.part;
            if (!p || e.target.closest('.mx-vol')) return;
            const act = e.target.closest('[data-act]')?.dataset.act || 'arm';
            if (act === 'prev') step(p, -1);
            else if (act === 'next') step(p, 1);
            else if (act === 'swap') swap(p, e.target.closest('[data-to]').dataset.to);
            else if (act === 'mute') { muted[p] = !muted[p]; sendVolumes(); refresh(); }
            else if (act === 'solo') { solo = solo === p ? '' : p; sendVolumes(); refresh(); }
            else {
                switchEQ(p);
                if (act === 'eq') showTab('eq');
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
            } else pick(b.dataset.part || activePart, id);
        });
        $('mxTabTones').addEventListener('click', () => showTab('tones'));
        $('mxTabEq').addEventListener('click', () => showTab('eq'));
        $('mxTabs').addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; showTab(tab === 'eq' ? 'tones' : 'eq'); $(tab === 'eq' ? 'mxTabEq' : 'mxTabTones').focus(); });
        const clearSearch = () => { query = quick = ''; $('mxSearch').value = ''; };
        // Tapping the active quick search again goes back to the category list.
        $('mxQuick').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const w = !query.trim() && quick === b.dataset.q ? '' : b.dataset.q; clearSearch(); filter = ''; quick = w; renderList(true); });
        $('mxCats').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cat = b.dataset.cat; filter = ''; clearSearch(); renderList(true); });
        document.querySelectorAll('[data-mxfilter]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.mxfilter; filter = !query.trim() && filter === k ? '' : k; clearSearch(); renderList(true); }));
        $('mxSearch').addEventListener('input', e => { query = e.target.value; quick = ''; renderList(true); });
        // Do not leave the keyboard silent if the page is closed with a part muted.
        window.addEventListener('pagehide', () => { if (solo || PARTS.some(p => muted[p])) { solo = ''; PARTS.forEach(p => { muted[p] = false; }); sendVolumes(); refresh(); } });
        ready = true;
        renderList();
    }
    return { init, reload, refresh, gate, externalVolume, assign, setVolume };
})();
