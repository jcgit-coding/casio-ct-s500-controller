/* FOCUS (v382) -- the song fills the window, with two side panels that open and close:
   Songs (the event list) and Mixer (volumes, mute, transpose, octave, panic).
   The Mixer panel owns no state: it drives the controls of the Mixer view and copies what they show. */
const Focus = (() => {
    const $ = id => document.getElementById(id), PARTS = ['U1', 'U2', 'L'];
    let ui, open = false, entry = false, pending = null, lock = null, noteTimer = 0;
    const panels = { songs: false, mix: false };
    let font = 14;
    try { font = Number(localStorage.getItem('casioFocusFont')) || 14; } catch (e) {}

    const view = () => $('lib-chords-view');
    const wide = () => innerWidth >= 1000 && innerHeight > 500; // panels sit beside the song; otherwise over it
    const both = () => innerWidth >= 1200 && innerHeight > 500; // room for the two panels and the song
    const event = () => EventsMgr.getAll().find(e => e.id === EventsMgr.activeEventId);
    const songsOf = e => (e?.songs || []).map(s => (typeof s === 'string' ? { id: s, versionFile: null } : s));
    const info = id => RepertoireSync.allSongs.find(s => s.id === id) || { title: id, artist: '' };
    const current = () => pending || RepertorioApp.currentSong?._id;

    const HTML = `
        <div class="fo-top">
            <button type="button" id="foExit" title="Exit Focus (Esc)">Exit</button>
            <button type="button" id="foSongs" aria-controls="foPanelSongs">Songs</button>
            <div class="fo-title"><b id="foTitle"></b><span id="foSub" role="status"></span></div>
            <div class="fo-tools">
                <button type="button" id="foTrnDown" aria-label="Song transpose down">-</button>
                <button type="button" id="foTrnVal" title="Transpose of the chords on screen (tap to reset)"></button>
                <button type="button" id="foTrnUp" aria-label="Song transpose up">+</button>
                <button type="button" id="foSmaller" aria-label="Smaller text">A-</button>
                <button type="button" id="foLarger" aria-label="Larger text">A+</button>
                <button type="button" id="_fs-yt" title="Play or pause the YouTube video">YT Play</button>
            </div>
            <button type="button" id="foMix" aria-controls="foPanelMix">Mixer</button>
        </div>
        <aside class="fo-panel" id="foPanelSongs" aria-label="Songs of the event">
            <select id="foEvent" class="search-input" aria-label="Event"></select>
            <div class="fo-list" id="foList"></div>
        </aside>
        <aside class="fo-panel" id="foPanelMix" aria-label="Mixer">
            ${PARTS.map(p => `<div class="mx-layer mx-${p} fo-layer" data-part="${p}">
                <div class="fo-row"><b class="fo-badge">${p}</b><span class="fo-tone"></span><button type="button" data-mute>Mute</button></div>
                <label class="mx-vol"><input type="range" min="0" max="127" aria-label="${p} volume"><b class="mx-val"></b></label>
            </div>`).join('')}
            ${[['Transpose', 'gTrn'], ['Octave', 'gOct']].map(([l, k]) => `<div class="fo-row fo-step"><span>${l}</span><button type="button" data-press="${k}Minus" aria-label="Piano ${l.toLowerCase()} down">-</button><b data-copy="${k}Val"></b><button type="button" data-press="${k}Plus" aria-label="Piano ${l.toLowerCase()} up">+</button><button type="button" data-press="${k}Reset">Reset</button></div>`).join('')}
            <div class="fo-row"><button type="button" id="foPanic" data-press="btnPanic">Panic</button><button type="button" id="foMidi" data-press="btnConnectMidi" title="Tap to reconnect the Casio"><i class="status-indicator"></i><span></span></button></div>
            <button type="button" id="foFull">Open full Mixer</button>
        </aside>
        <div class="fo-nav"><button type="button" id="foPrev"></button><button type="button" id="foNext"></button></div>`;

    function build() {
        ui = document.createElement('div');
        ui.id = 'focusUI'; ui.className = 'mx'; ui.hidden = true; ui.innerHTML = HTML;
        document.body.appendChild(ui);
        const on = (id, fn) => $(id).addEventListener('click', fn);
        on('foExit', close);
        on('foSongs', () => toggle('songs'));
        on('foMix', () => toggle('mix'));
        on('foTrnDown', () => RepertorioApp._shiftTranspose(-1));
        on('foTrnUp', () => RepertorioApp._shiftTranspose(1));
        on('foTrnVal', () => RepertorioApp._resetTranspose());
        on('foSmaller', () => zoom(-2));
        on('foLarger', () => zoom(2));
        on('_fs-yt', () => note(!YouTubeSync.hasVideo() ? 'No video for this song. Add one in Library with the YouTube button.' : !YouTubeSync.player?.getPlayerState ? 'The video is not ready yet. Check the internet connection.' : (YouTubeSync.togglePlay(), '')));
        on('foPrev', () => nav(-1));
        on('foNext', () => nav(1));
        on('foFull', () => { close(); document.querySelector('.nav-tab[data-target="view-mixer"]').click(); });
        $('foEvent').addEventListener('change', e => EventsMgr.toggleActive(e.target.value || EventsMgr.activeEventId));
        $('foList').addEventListener('click', e => { const b = e.target.closest('[data-song]'); if (!b) return; go(b.dataset.song); if (!wide()) toggle('songs', false); });
        view().addEventListener('click', e => { if (open && !wide() && !e.target.closest('.chord')) { toggle('songs', false); toggle('mix', false); } });
        ui.querySelectorAll('.fo-layer').forEach(l => {
            const p = l.dataset.part, r = l.querySelector('input');
            r.addEventListener('input', () => { Mixer.setVolume(p, Number(r.value)); paintMix(); });
            r.addEventListener('change', () => saveAppState());
            l.querySelector('[data-mute]').addEventListener('click', () => document.querySelector(`#card-${p} [data-act="mute"]`).click());
        });
        // The + and - of the top bar act on touch-down, not on click(), so those go straight to Pitch.
        const steps = { gTrnMinus: () => Pitch.stepTranspose(-1, 'boton'), gTrnPlus: () => Pitch.stepTranspose(1, 'boton'), gOctMinus: () => Pitch.stepOctave(-1, 'boton'), gOctPlus: () => Pitch.stepOctave(1, 'boton') };
        ui.querySelectorAll('[data-press]').forEach(b => b.addEventListener('click', steps[b.dataset.press] || (() => $(b.dataset.press).click())));
        // Volumes and tones can also change on the Casio or in the Mixer: copy them whenever they do.
        const seen = new MutationObserver(() => { if (open && panels.mix) paintMix(); });
        ['mxLayers', 'pitchBar', 'btnConnectMidi'].forEach(id => seen.observe($(id), { subtree: true, childList: true, characterData: true, attributes: true }));
        document.addEventListener('visibilitychange', () => { if (open && !document.hidden) keepAwake(); });
        window.addEventListener('resize', () => { if (open) layout(); });
    }

    function paintMix() {
        ui.querySelectorAll('.fo-layer').forEach(l => {
            const p = l.dataset.part, card = $('card-' + p), v = card.querySelector('.mx-val').textContent, r = l.querySelector('input');
            const live = Number(eqState[p][7]); // the card repaints a moment later while dragging
            const val = Number.isFinite(live) ? live : Number(v);
            l.querySelector('.fo-tone').textContent = card.querySelector('.mx-tone').textContent;
            if (Number(r.value) !== val) r.value = val;
            r.style.setProperty('--p', (val / 1.27) + '%');
            l.querySelector('.mx-val').textContent = val;
            const m = card.querySelector('[data-act="mute"]').classList.contains('on'), b = l.querySelector('[data-mute]');
            b.classList.toggle('on', m); b.setAttribute('aria-pressed', m); b.textContent = m ? 'Muted' : 'Mute';
            l.classList.toggle('mx-silent', card.classList.contains('mx-silent'));
        });
        ui.querySelectorAll('[data-copy]').forEach(b => { b.textContent = $(b.dataset.copy).textContent; });
        $('foMidi').querySelector('i').className = $('statusIndicator').className;
        $('foMidi').querySelector('span').textContent = $('statusText').textContent;
    }

    // Title, position, transpose, list and Prev / Next. Called on every song, event or transpose change.
    function paint() {
        if (!open) return;
        const evt = event(), list = songsOf(evt), id = current(), i = list.findIndex(s => s.id === id), song = RepertorioApp.currentSong;
        $('foTitle').textContent = pending ? info(id).title : song?.title || 'No song open';
        if (!noteTimer) $('foSub').textContent = !evt ? (pending ? info(id).artist : song?.artist) || 'Pick one in Library, or an event in Songs' : i < 0 ? 'Outside the event · ' + evt.name : `Song ${i + 1} of ${list.length} · ${evt.name}`;
        const st = RepertorioApp._semitoneShift || 0;
        $('foTrnVal').textContent = 'Song ' + (st > 0 ? '+' + st : st);
        const step = (el, word, s, off) => { el.innerHTML = `<b>${word}</b>` + (s ? `<span>${escHtml(info(s.id).title)}</span>` : ''); el.disabled = off; };
        step($('foPrev'), '← Prev', i > 0 ? list[i - 1] : null, !!evt && i <= 0);
        step($('foNext'), 'Next →', list[i + 1], !!evt && !list[i + 1]); // outside the event, Next starts it
        if (!panels.songs) return;
        const events = EventsMgr.getAll().sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
        $('foEvent').innerHTML = '<option value="">Choose an event…</option>' + events.map(e => `<option value="${escHtml(e.id)}">${escHtml(e.name)}</option>`).join('');
        $('foEvent').value = evt?.id || '';
        $('foList').innerHTML = list.map((s, n) => {
            const t = RepertorioApp.shiftFor(s.id);
            return `<button type="button" data-song="${escHtml(s.id)}"${n === i ? ' class="on" aria-current="true"' : ''}><b>${n + 1}</b><span>${escHtml(info(s.id).title)}<small>${escHtml(info(s.id).artist)}</small></span>${t ? `<em>${t > 0 ? '+' + t : t}</em>` : ''}</button>`;
        }).join('') || `<p>${evt ? 'This event has no songs yet.' : 'Choose an event to see its songs here and use Prev and Next.'}</p>`;
    }

    function note(text) {
        if (!text) return;
        $('foSub').textContent = text;
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => { noteTimer = 0; paint(); }, 4000);
    }

    // Counts from the song asked for last, so quick taps move one song each.
    async function go(id) {
        const s = songsOf(event()).find(x => x.id === id);
        pending = id; paint();
        await RepertoireSync.openSong(id, s?.versionFile || '');
        if (pending === id) { pending = null; paint(); }
    }
    function nav(dir) {
        const list = songsOf(event());
        if (!list.length) {
            if (open) { toggle('songs', true); note(event() ? 'This event has no songs yet.' : 'Choose an event to use Prev and Next.'); }
            return;
        }
        const i = list.findIndex(s => s.id === current()), t = i < 0 ? (open && dir > 0 ? list[0] : null) : list[i + dir];
        if (t) return go(t.id);
    }

    function toggle(name, show = !panels[name]) {
        if (show && !both()) panels.songs = panels.mix = false; // one at a time
        panels[name] = show;
        layout(); paint(); paintMix();
        if (name === 'songs' && show) $('foList').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    }
    function layout() {
        if (!both() && panels.songs && panels.mix) panels.songs = false;
        document.body.classList.toggle('fo-songs', open && panels.songs);
        document.body.classList.toggle('fo-mix', open && panels.mix);
        [['foSongs', 'foPanelSongs', 'songs'], ['foMix', 'foPanelMix', 'mix']].forEach(([b, p, k]) => { $(p).hidden = !panels[k]; $(b).classList.toggle('on', panels[k]); $(b).setAttribute('aria-expanded', panels[k]); });
        RepertorioApp._tocPlace?.();
    }
    function zoom(d) {
        font = Math.min(32, Math.max(10, font + d));
        view().style.fontSize = font + 'px';
        try { localStorage.setItem('casioFocusFont', font); } catch (e) {}
    }
    async function keepAwake() {
        if (!navigator.wakeLock || (lock && !lock.released)) return;
        try { const l = await navigator.wakeLock.request('screen'); if (open) lock = l; else l.release(); } catch (e) { /* low battery or not allowed: the device decides */ }
    }

    function show() {
        if (open) return;
        open = true;
        if (!entry) { history.pushState(null, ''); entry = true; } // so Back closes Focus, not the app
        if (!wide()) panels.songs = panels.mix = false;
        view().classList.add('fullscreen-song');
        view().style.fontSize = font + 'px';
        ui.hidden = false;
        keepAwake(); layout(); paint(); paintMix();
    }
    function close() {
        if (!open) return;
        open = false;
        view().classList.remove('fullscreen-song');
        view().style.fontSize = '';
        ui.hidden = true;
        lock?.release().catch(() => {}); lock = null;
        layout();
    }
    function init() {
        build();
        // Esc and the Back button of the tablet leave Focus
        document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
        window.addEventListener('popstate', () => { entry = false; close(); });
    }
    return { init, show, close, nav, paint, isOpen: () => open };
})();
