/* FOCUS (v382) -- the song fills the window, with a side panel that opens and closes: Songs (the event list).
   The Mixer button opens the Mixer itself (v391); the Focus button there comes back to the song. */
const Focus = (() => {
    const $ = id => document.getElementById(id);
    let ui, open = false, entry = false, pending = null, lock = null, noteTimer = 0;
    let songs = false; // Songs panel open
    let font = 14;
    try { font = Number(localStorage.getItem('casioFocusFont')) || 14; } catch (e) {}

    const view = () => $('lib-chords-view');
    const wide = () => innerWidth >= 1000 && innerHeight > 500; // the panel sits beside the song; otherwise over it
    const event = () => EventsMgr.current();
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
            <button type="button" id="foSilence" class="btn-danger" title="Silence (All Sound Off / Stop Hanging Notes)">Silence</button>
            <button type="button" id="foMix" title="Open the Mixer (its Focus button comes back here)">Mixer</button>
        </div>
        <aside class="fo-panel" id="foPanelSongs" aria-label="Songs of the event">
            <select id="foEvent" class="search-input" aria-label="Event"></select>
            <div class="fo-list" id="foList"></div>
        </aside>
        <div class="fo-nav"><button type="button" id="foPrev"></button><button type="button" id="foNext"></button></div>`;

    function build() {
        ui = document.createElement('div');
        ui.id = 'focusUI'; ui.className = 'mx'; ui.hidden = true; ui.innerHTML = HTML;
        document.body.appendChild(ui);
        const on = (id, fn) => $(id).addEventListener('click', fn);
        on('foExit', close);
        on('foSongs', () => toggle());
        on('foSilence', () => window.silenceAll?.());
        on('foMix', () => { close(); document.querySelector('.nav-tab[data-target="view-mixer"]').click(); window.scrollTo(0, 0); });
        on('foTrnDown', () => RepertorioApp._shiftTranspose(-1));
        on('foTrnUp', () => RepertorioApp._shiftTranspose(1));
        on('foTrnVal', () => RepertorioApp._resetTranspose());
        on('foSmaller', () => zoom(-2));
        on('foLarger', () => zoom(2));
        on('_fs-yt', () => note(!YouTubeSync.hasVideo() ? 'No video for this song. Add one in Library with the YouTube button.' : !YouTubeSync.player?.getPlayerState ? 'The video is not ready yet. Check the internet connection.' : (YouTubeSync.togglePlay(), '')));
        on('foPrev', () => nav(-1));
        on('foNext', () => nav(1));
        $('foEvent').addEventListener('change', e => EventsMgr.toggleActive(e.target.value || EventsMgr.activeEventId));
        $('foList').addEventListener('click', e => { const b = e.target.closest('[data-song]'); if (!b) return; go(b.dataset.song); if (!wide()) toggle(false); });
        view().addEventListener('click', e => { if (open && !wide() && !e.target.closest('.chord')) toggle(false); });
        document.addEventListener('visibilitychange', () => { if (open && !document.hidden) keepAwake(); });
        window.addEventListener('resize', () => { if (open) layout(); });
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
        if (!songs) return;
        const events = EventsMgr.getAll().sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
        $('foEvent').innerHTML = (EventsMgr.random ? `<option value="${escHtml(evt.id)}">${escHtml(evt.name)}</option>` : '<option value="">Choose an event…</option>') + events.map(e => `<option value="${escHtml(e.id)}">${escHtml(e.name)}</option>`).join('');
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
            if (open) { toggle(true); note(event() ? 'This event has no songs yet.' : 'Choose an event to use Prev and Next.'); }
            return;
        }
        const i = list.findIndex(s => s.id === current()), t = i < 0 ? (open && dir > 0 ? list[0] : null) : list[i + dir];
        if (t) return go(t.id);
    }

    function toggle(show = !songs) {
        songs = show;
        layout(); paint();
        if (show) $('foList').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    }
    function layout() {
        document.body.classList.toggle('fo-songs', open && songs);
        $('foPanelSongs').hidden = !songs;
        $('foSongs').classList.toggle('on', songs);
        $('foSongs').setAttribute('aria-expanded', songs);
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

    function show(withList) {
        if (open) return;
        open = true;
        if (!entry) { history.pushState(null, ''); entry = true; } // so Back closes Focus, not the app
        if (!wide()) songs = false;
        else if (withList === true) songs = true;
        view().classList.add('fullscreen-song');
        view().style.fontSize = font + 'px';
        ui.hidden = false;
        keepAwake(); layout(); paint();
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
