// ── HTML/JS escaping for everything interpolated into innerHTML / inline handlers (v301, fixes A1 stored XSS)
const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
// For a string argument inside an inline onclick="fn('...')": JS-escape first, HTML-escape after (the browser decodes entities before running the JS).
const jsArg = v => escHtml(String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[\n\r]/g, ' '));
// One GitHub token: 'casioGhToken' (presets) is the source of truth; 'github_pat' is the legacy key (v301 R4).
const ghPat = () => { try { return localStorage.getItem('casioGhToken') || localStorage.getItem('github_pat') || ''; } catch (e) { return ''; } };
const setGhPat = t => { try { if (t) { localStorage.setItem('casioGhToken', t); localStorage.setItem('github_pat', t); } else { localStorage.removeItem('casioGhToken'); localStorage.removeItem('github_pat'); } } catch (e) {} };
const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? escHtml(u) : '#';
const syncLibUrl = (patch) => {
    try {
        const u = new URL(window.location.href);
        for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === undefined || v === '') u.searchParams.delete(k);
            else u.searchParams.set(k, String(v));
        }
        history.replaceState(null, '', u.toString());
    } catch {}
};

/**
 * CasioController Pro - Módulo de Repertorio
 * Maneja la lógica de extracción de canciones, transposición de acordes y calendario de eventos.
 */

const RepertorioApp = {
    db: { canciones: [], calendario: [] },
    currentSong: null,
    
    notes:      ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"],
    noteLabels: ["C", "C# / Db", "D", "D# / Eb", "E", "F", "F# / Gb", "G", "G# / Ab", "A", "A# / Bb", "B"],

    init() {
        this.bindEvents();
        this.initSubTabs();
        this.populateTransposeDropdown(null);
        Focus.init();
        console.log("Library Module Initialized.");
    },

    // Extracts root note from keys like "Bm", "F#m", "C#m", "D", "Bb", etc.
    normalizeNoteRoot(key) {
        if (!key) return 'C';
        const flatToSharp = { 'Bb': 'A#', 'Eb': 'D#', 'Ab': 'G#', 'Db': 'C#', 'Gb': 'F#' };
        const m = (key + '').match(/^([A-G][#b]?)/);
        if (!m) return 'C';
        return flatToSharp[m[1]] || m[1];
    },

    initSubTabs() {
        const btnSongs = document.getElementById('lib-tab-btn-songs');
        const btnEvents = document.getElementById('lib-tab-btn-events');
        const panelSongs = document.getElementById('lib-subpanel-songs');
        const panelEvents = document.getElementById('lib-subpanel-events');

        if (btnSongs && btnEvents) {
            btnSongs.addEventListener('click', () => {
                btnSongs.classList.add('active-tab');
                btnEvents.classList.remove('active-tab');
                if (panelSongs) panelSongs.style.display = 'flex';
                if (panelEvents) panelEvents.style.display = 'none';
                syncLibUrl({ tab: 'songs' });
            });

            btnEvents.addEventListener('click', () => {
                btnEvents.classList.add('active-tab');
                btnSongs.classList.remove('active-tab');
                if (panelSongs) panelSongs.style.display = 'none';
                if (panelEvents) panelEvents.style.display = 'flex';
                EventsMgr.render();
                EventsSync.sync();
                const on = document.getElementById('lib-event-on'), list = document.getElementById('lib-event-list');
                if (on) list.scrollTop += on.getBoundingClientRect().top - list.getBoundingClientRect().top; // the active event in sight
                syncLibUrl({ tab: 'events' });
            });

            const urlTab = new URLSearchParams(window.location.search).get('tab');
            if (urlTab === 'events') btnEvents.click();
        }
    },

    _semitoneShift: 0,

    bindEvents() {
        // lib-btn-import opens LacuerdaImport via its inline onclick; a second listener calling the
        // text-import path threw a TypeError (its inputs do not exist) -- removed in v301.
        document.getElementById('lib-transpose-down')?.addEventListener('click', () => this._shiftTranspose(-1));
        document.getElementById('lib-transpose-up')?.addEventListener('click', () => this._shiftTranspose(+1));
        document.getElementById('lib-transpose-reset')?.addEventListener('click', () => this._resetTranspose());
        document.getElementById('lib-btn-fullscreen').addEventListener('click', () => Focus.show());
        document.getElementById('btnMixerToFullLib')?.addEventListener('click', () => {
            document.querySelector('.nav-tab[data-target="view-library"]')?.click();
            Focus.show();
        });

        // ← → to navigate between songs in the active event
        document.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            Focus.nav(e.key === 'ArrowRight' ? 1 : -1);
        });
    },

    _shiftTranspose(delta) {
        if (!this.currentSong) return;
        this._semitoneShift = Math.max(-12, Math.min(12, this._semitoneShift + delta));
        this._applyTransposeShift();
    },

    _resetTranspose() {
        if (!this.currentSong) return;
        this._semitoneShift = 0;
        this._applyTransposeShift();
    },

    // Transpose chosen for each song of each event, kept while the app is open; the saved event does not change.
    _shifts: new Map(),
    _shiftKey: id => (EventsMgr.current()?.id || '') + '|' + id,
    shiftFor(id) {
        const kept = this._shifts.get(this._shiftKey(id));
        if (kept !== undefined) return kept;
        const evt = EventsMgr.current();
        return evt?.songs?.find(s => (s.id || s) === id)?.transpose || 0;
    },
    restoreShift(id) {
        this._semitoneShift = this.shiftFor(id);
        if (this._semitoneShift) this._applyTransposeShift();
    },

    _applyTransposeShift() {
        if (this.currentSong?._id) this._shifts.set(this._shiftKey(this.currentSong._id), this._semitoneShift);
        this.applyTranspose(this._semitoneShift);
        this._updateTransposeLabels();
        syncLibUrl({ trn: this._semitoneShift || null });
        if (typeof YouTubeSync !== 'undefined') YouTubeSync.updateKeyStatus();
    },

    populateTransposeDropdown(originalKey) {
        this._semitoneShift = 0;
        this._updateTransposeLabels();
    },

    setSong(title, artist, rawText, originalKey) {
        const titleEl = document.getElementById('lib-song-title');
        const artistEl = document.getElementById('lib-song-artist');
        let parsedHTML = this.parseRawTextToChords(rawText);

        this.currentSong = {
            _id: this._pendingSongId || null,
            title: title || "Song",
            artist: artist || "Artist",
            rawText: rawText,
            originalContent: parsedHTML,
            originalKey: originalKey || 'C'
        };
        this._pendingSongId = null;

        if (titleEl) titleEl.innerText = this.currentSong.title;
        if (artistEl) artistEl.innerText = this.currentSong.artist;

        const sourceLinkEl = document.getElementById('lib-song-source-link');
        if (sourceLinkEl) {
            const activeFile = this._activeVersion;
            const versions = this._songMeta?.versions || [];
            const activeVersion = activeFile ? versions.find(v => v.file === activeFile) : versions[0];
            const sourceUrl = activeVersion?.source;
            if (sourceUrl) {
                sourceLinkEl.href = sourceUrl;
                sourceLinkEl.style.display = 'inline';
            } else {
                sourceLinkEl.style.display = 'none';
            }
        }

        this.populateTransposeDropdown(this.currentSong.originalKey);
        this.renderChords(this.currentSong.originalContent);

        const btnSave = document.getElementById('lib-btn-save-cloud');
        if (btnSave) btnSave.style.display = 'inline-block';

        this.paintEvent();
        this.markOpen();
        requestAnimationFrame(() => this._tocPlace?.()); // the rows above the song may have changed
    },

    // Row above the song: its place in the active event, and the button that adds it to any event.
    paintEvent() {
        const id = this.currentSong?._id;
        let banner = document.getElementById('_evt-add-banner');
        if (!id) { if (banner) banner.hidden = true; return; }
        if (!banner) {
            banner = document.createElement('div');
            banner.id = '_evt-add-banner';
            document.getElementById('lib-song-head').appendChild(banner);
        }
        banner.hidden = false;
        const evt = EventsMgr.current(), random = !!EventsMgr.random;
        const list = evt?.songs || [], i = list.findIndex(s => (s.id || s) === id);
        banner.innerHTML = `<span>${evt ? (random ? 'Random' : 'Active event: ' + escHtml(evt.name)) : 'No active event'}${i < 0 ? '' : ` · Song ${i + 1} of ${list.length}`}</span>
            ${random ? '<button type="button" class="btn" title="Leave the random list" onclick="EventsMgr.toggleActive()">End</button>' : ''}
            <button type="button" class="btn btn-primary" onclick="EventsMgr.askAdd(RepertorioApp.currentSong?._id)">+ Add</button>`;
    },

    // The open song stands out in the lists.
    markOpen() {
        const id = this.currentSong?._id;
        document.querySelectorAll('#view-library .lib-row[data-song]').forEach(r => r.classList.toggle('on', r.dataset.song === id));
    },

    importFromText() {
        const title = document.getElementById('lib-song-title-input').value.trim() || "Custom Song";
        const artist = document.getElementById('lib-song-artist-input').value.trim() || "Unknown Artist";
        const rawText = document.getElementById('lib-raw-text-input').value;
        
        if (!rawText.trim()) {
            return alert("Please paste lyrics and chords into the text box.");
        }

        const titleEl = document.getElementById('lib-song-title');
        const artistEl = document.getElementById('lib-song-artist');
        const chordsEl = document.getElementById('lib-chords-view');

        // Parsear el texto crudo y detectar acordes para envolverlos
        let parsedHTML = this.parseRawTextToChords(rawText);

        this.currentSong = {
            title: title,
            artist: artist,
            originalContent: parsedHTML
        };

        titleEl.innerText = this.currentSong.title;
        artistEl.innerText = this.currentSong.artist;
        this._semitoneShift = 0;
        this.renderChords(this.currentSong.originalContent);
    },

    parseRawTextToChords(text) {
        // What may follow the root: Gma7, E7(#9), C#m7b5, E°, FAdd2, ESUS4, Em7(no 5th), 6/9...
        const QUAL = "(?:[#b♯♭])?(?:maj|Maj|MAJ|min|dim|Dim|aug|sus|SUS|Sus|[Aa]dd|ADD|ma(?=[\\d(])|mi(?=\\d)|m|M|[°ºøΔ+*'^]|-5(?![\\d-])|[#b♯♭](?=\\d)|\\d+|\\((?:maj|sus|add|dim|aug|no|omit|th|rd|m|[#b♯♭+\\-,/. ]|\\d)+\\))*(?:\\/\\d+)?";
        // Notación inglesa: C D E F G A B
        const EN_ROOT = '[CDEFGAB]', EN_QUAL = QUAL;
        const EN_BASS  = '(?:\\/[A-Ga-g](?:[#b♯♭])?(?![a-z]))?';

        // Notación española/solfège: DO RE MI FA SOL LA SI (y mayúsculas mixtas como Sol, Sim, Fa#)
        const ES_ROOT = '(?:DO|RE|MI|FA(?!dd)|SOL|LA|SI|Do|Re|Mi|Fa|Sol|La|Si)', ES_QUAL = QUAL;
        const ES_BASS  = '(?:\\/(?:DO|RE|MI|FA|SOL|LA|SI|Do|Re|Mi|Fa|Sol|La|Si)(?:[#b♯♭])?)?';
        const LONE_BASS = '(?<=\\s)\\/[A-G][#b♯♭]?(?=\\s|$)'; // "E° /A#"

        // Notes for the player inside a line of chords: they are neither chords nor lyrics
        const NOTE = '\\(?\\b(?:x\\s?\\d+|\\d+\\s?(?:x|v|veces|vez)|(?:[23]da|[1-4]ra|[1-4]ª)?\\s?(?:vez|veces|vuelta)|bis|solo de [a-z]+|intro?|coro|verso|estrofa|puente|final|outro|solo|instrumental|interludio|brass|punteo|guitarra|piano|bajo)(?![\\wáéíóúñ])\\.?\\)?|\\b[xX\\d]{6}\\b';
        const NOTE_RE = new RegExp(NOTE, 'gi');
        const isTab = s => /^[A-Ga-g][#b]?\s?[-|\]:>}/_]/.test(s) && /-{4,}|_{4,}|\d-+\d-/.test(s) || /^[A-G]=\s+\d/.test(s);

        // Español PRIMERO: DO/RE/MI etc deben ganar sobre D/E/... inglés
        const CHORD_STRIP_RE = new RegExp(
            `(?:${ES_ROOT}${ES_QUAL}${ES_BASS}|${EN_ROOT}${EN_QUAL}${EN_BASS}|${LONE_BASS})`, 'g'
        );

        // Solo notación inglesa (para líneas "//G C//")
        const EN_ONLY_RE = new RegExp(`${EN_ROOT}${EN_QUAL}${EN_BASS}`, 'g');

        // Etiquetas de sección conocidas (para styling y detección)
        // Tolera decoración de bordes ([Coro], -CORO-, ::Coro::, "-- Coro --", "+++Coro+++"),
        // número delante (2.Pre-Coro, 1ºVerso), número/romano/#1/x2/(x2)/veces después;
        // captura el label limpio en el grupo 1.
        const SECTION_LABEL_RE = /^[<>[(\-=*~./+#:\s]*((?:\d+[º°]?[\s.:\-#]*)?(?:Coro|Estrofa|Verso|Puente|Intro|Outro|Bridge|Chorus|Verse|Pre\s?-?(?:[Cc]oro|[Cc]horus|Estribillo)|Vamp|Tag|Interludio|Instrumental|Solo|Final|Llave|Estribillo|Intermedio|Coda|Bajada|Refr[aá]n|Refrain)(?:[\s:.#\-–]*(?:\d+|I{1,3}|IV|V|VI{0,3}|IX|XI{0,3}))?)\s*(?:x\s*\d+|\(\s*x\s*\d+\s*\)|veces)?\s*(?:\([^)]*\))?[<\])>\-=*~./+#:\s]*$/i;

        // Etiqueta corta al inicio ("Abajo:", "-Piano:"): hasta 3 palabras, para no tragarse frases con ":)"
        const LABEL1_RE = /^[-*\s]*[A-Za-záéíóúüñÁÉÍÓÚÜÑ\d().]+(?:\s+[A-Za-záéíóúüñÁÉÍÓÚÜÑ\d().]+){0,2}\s*:\s*/;
        const LABEL2_RE = /^(?:instrumental|intro|solo|puente|final|outro|interludio|acordes)\b[\s:]*/i;
        const isChordLine = (line) => {
            const trimmed = line.trim();
            if (!trimmed || isTab(trimmed)) return false;
            // Líneas entre barras de repetición ("//G   C//", "//Gm - F - Bb//"): son acordes solo si TODO
            // es notación inglesa (así la letra "//Si//" o "//La//" no se confunde con acordes)
            if (trimmed.startsWith('//')) {
                const inner = trimmed.replace(/\/{2,}/g, ' ').replace(/\(x\s*\d+\)/gi, '').trim();
                if (!inner) return false;
                const enLeft = inner.replace(EN_ONLY_RE, '').replace(/[\s\-–—|./\\()\[\]*,]+/g, '').replace(/\d+/g, '').trim();
                return enLeft.length === 0;
            }
            // Etiquetas de sección puras → nunca son línea de acordes
            if (SECTION_LABEL_RE.test(trimmed)) return false;
            // Strip etiqueta de sección al inicio ("Intro:", "-Piano:", "INSTRUMENTAL ", "acordes "), incluyendo repeticiones como (x3)
            const noLabel = trimmed
                .replace(LABEL1_RE, '')
                .replace(LABEL2_RE, '')
                .replace(/\(?\bx\s*\d+\)?/gi, '')  // "(x3)", "(x 2)", "x8"
                .trim();
            if (!noLabel) return false;
            const bare = noLabel.replace(NOTE_RE, ' ');
            if ((noLabel.match(NOTE_RE) || []).some(w => /[a-z]{2}/i.test(w) && !/^[x\d]+$/i.test(w))) { // with words in the line, one loose letter is not enough to call it chords
                const ms = bare.match(CHORD_STRIP_RE) || [];
                if (ms.length < 2 && !ms.some(m => m.length > 1)) return false;
            }
            const leftover = bare.replace(CHORD_STRIP_RE, '').replace(/[\s\-–—|./\\()\[\]*,:=_%~!>&]+/g, '').replace(/\d+/g, '').trim();
            if (leftover.length !== 0) return false;
            // "A, A, A, A..." es letra, no acordes: con comas se exige algún acorde que no sea una letra suelta
            if (noLabel.includes(',')) {
                const ms = noLabel.match(CHORD_STRIP_RE) || [];
                if (ms.every(m => m.length <= 1)) return false;
            }
            return true;
        };
        // Longitud del prefijo de etiqueta ("Abajo: ", "INSTRUMENTAL ") que no debe resaltarse como acorde
        const labelLen = (s) => {
            const t = s.replace(/^\s+/, '');
            const lead = s.length - t.length;
            const m1 = LABEL1_RE.exec(t);
            const rest = m1 ? t.slice(m1[0].length) : t;
            const m2 = LABEL2_RE.exec(rest);
            return lead + (m1 ? m1[0].length : 0) + (m2 ? m2[0].length : 0);
        };

        // Español PRIMERO también en highlight
        const CHORD_RE = new RegExp(
            `(${ES_ROOT}${ES_QUAL}${ES_BASS}|${EN_ROOT}${EN_QUAL}${EN_BASS}|${LONE_BASS})`, 'g'
        );

        // Separa acordes concatenados sin espacio: "FAFA" → "FA FA", "SIbFASOLm7" → "SIb FA SOLm7"
        const CHORD_FIND_RE = new RegExp(
            `${ES_ROOT}${ES_QUAL}${ES_BASS}|${EN_ROOT}${EN_QUAL}${EN_BASS}`, 'g'
        );
        const splitConcatChords = (line) => {
            let result = '';
            let lastEnd = 0;
            let prevEnd = -1;
            let m;
            CHORD_FIND_RE.lastIndex = 0;
            while ((m = CHORD_FIND_RE.exec(line)) !== null) {
                const gap = line.slice(lastEnd, m.index);
                result += gap + (m.index === prevEnd ? ' ' : '') + m[0];
                lastEnd = m.index + m[0].length;
                prevEnd = lastEnd;
            }
            result += line.slice(lastEnd);
            return result;
        };

        const lines = text.split('\n');
        const htmlLines = lines.map(line => {
            const trimmed = line.trim();
            // Etiqueta de sección → resaltar con estilo propio
            const secMatch = SECTION_LABEL_RE.exec(trimmed);
            if (secMatch) {
                const label = escHtml((secMatch[1] || trimmed).trim().replace(/^[\s:.#\-–]+|[\s:.#\-–]+$/g, ''));
                return `<span style="display:inline-block;margin-top:10px;margin-bottom:2px;font-size:12px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:var(--accent);opacity:0.75;">${label}</span>`;
            }
            // Escape the raw line before it becomes HTML: song text is untrusted (A1).
            const safeLine = escHtml(line);
            let parsedLine = safeLine;
            if (isChordLine(line)) {
                const n = trimmed.startsWith('//') ? 0 : labelLen(safeLine);
                const paint = s => splitConcatChords(s).replace(CHORD_RE, chord => `<span class='chord' style='color:var(--accent); font-weight:bold;'>${chord}</span>`);
                const rest = safeLine.slice(n), notes = rest.match(NOTE_RE) || [];
                parsedLine = safeLine.slice(0, n) + rest.split(NOTE_RE).map((s, i) => paint(s) + (notes[i] || '')).join('');
            }
            return parsedLine.replace(/ {2}/g, '&nbsp;&nbsp;');
        });

        return htmlLines.join('<br>');
    },

    applyTranspose(steps) {
        if(!this.currentSong) return;
        
        if (steps === 0) {
            this.renderChords(this.currentSong.originalContent);
            return;
        }

        // Mapa solfège → semitono y viceversa
        const ES_TO_EN = { 'DO':'C','RE':'D','MI':'E','FA':'F','SOL':'G','LA':'A','SI':'B',
                           'Do':'C','Re':'D','Mi':'E','Fa':'F','Sol':'G','La':'A','Si':'B' };
        const EN_TO_ES = { 'C':'Do','D':'Re','E':'Mi','F':'Fa','G':'Sol','A':'La','B':'Si' };

        const transposeRoot = (root) => {
            // Detectar si es solfège y convertir a inglés para transponer
            root = root.replace('♯', '#').replace('♭', 'b');
            let enRoot = root.replace(/[#b]$/, ''), isSpanish = false;
            for (const [es, en] of Object.entries(ES_TO_EN)) {
                if (root.toUpperCase().startsWith(es.toUpperCase()) &&
                    (root.length === es.length || '#b'.includes(root[es.length]))) {
                    enRoot = en;
                    isSpanish = es.length > 1; // DO/RE/MI/FA/SOL/LA/SI son >1 char
                    break;
                }
            }
            let idx = this.notes.indexOf(enRoot);
            if (idx !== -1 && root.includes('#')) idx = (idx + 1) % 12; // also B# and E#
            // bemol (Bb, Eb, Ab, SIb...): un semitono menos que la nota natural
            if (idx !== -1 && root.length > 1 && root.endsWith('b')) idx = (idx + 11) % 12;
            if (idx === -1) return root;
            let newIdx = ((idx + steps) % 12 + 12) % 12;
            const transposed = this.notes[newIdx];
            // Devolver en el mismo sistema (español o inglés)
            if (isSpanish) {
                const base = transposed.replace('#','');
                return (EN_TO_ES[base] || base) + (transposed.includes('#') ? '#' : '');
            }
            return transposed;
        };

        let newContent = this.currentSong.originalContent.replace(/(<span[^>]*class=['"]chord['"][^>]*>)(.*?)(<\/span>)/gi, (match, openTag, chordText, closeTag) => {
            // Transponer raíz y bajo (ej. D/F# → C/E, G/B → F/A) preservando sufijos
            const ES_ROOT_RE = /^(DO|RE|MI|FA(?!dd)|SOL|LA|SI|Do|Re|Mi|Fa|Sol|La|Si)(#|b|♯|♭)?/;
            const EN_ROOT_RE = /^([CDEFGAB])(#|b|♯|♭)?/;
            const esM = chordText.match(ES_ROOT_RE);
            const enM = !esM && chordText.match(EN_ROOT_RE);
            const root = esM ? esM[0] : (enM ? enM[0] : '');
            if (!root && chordText[0] !== '/') return openTag + chordText + closeTag;

            const slashIdx = chordText.lastIndexOf('/'); // the bass is after the last one: C6/9/E
            let transposedChord;
            if (slashIdx !== -1) {
                const qual = chordText.slice(root.length, slashIdx);
                const bassPart = chordText.slice(slashIdx + 1).replace(/^[a-g]/, c => c.toUpperCase());
                const esB = bassPart.match(ES_ROOT_RE);
                const enB = !esB && bassPart.match(EN_ROOT_RE);
                const bRoot = esB ? esB[0] : (enB ? enB[0] : '');
                const newBass = bRoot ? transposeRoot(bRoot) + bassPart.slice(bRoot.length) : bassPart;
                transposedChord = (root && transposeRoot(root)) + qual + '/' + newBass;
            } else {
                transposedChord = transposeRoot(root) + chordText.slice(root.length);
            }
            return openTag + transposedChord + closeTag;
        });

        this.renderChords(newContent);
    },

    renderChords(htmlContent) {
        const viewer = document.getElementById('lib-chords-view');
        viewer.innerHTML = htmlContent;
        this._renderSectionTOC(viewer);
    },

    _renderSectionTOC(viewer) {
        document.getElementById('_section-toc')?.remove();
        viewer.classList.remove('has-toc');
        const spans = [...viewer.querySelectorAll('span')].filter(s =>
            s.style.textTransform === 'uppercase' && s.style.color === 'var(--accent)'
        );
        if (spans.length < 3) return;
        viewer.classList.add('has-toc');

        const toc = document.createElement('div');
        toc.id = '_section-toc';
        toc.className = 'section-toc';

        const seen = {};
        spans.forEach((span, i) => {
            const base = span.textContent.trim().slice(0, 3).toUpperCase();
            seen[base] = (seen[base] || 0) + 1;
            const total = spans.filter(s => s.textContent.trim().slice(0, 3).toUpperCase() === base).length;
            const label = total > 1 ? `${base} ${seen[base]}` : base;
            const btn = document.createElement('button');
            btn.textContent = label;
            btn.title = span.textContent.trim();
            btn.onclick = () => span.scrollIntoView({ behavior: 'smooth', block: 'start' });
            toc.appendChild(btn);
        });

        // Va en <body>: un contenedor con efecto "cristal" rompía el position:fixed
        document.body.appendChild(toc);

        // Coloca el índice a la derecha del visor y a la altura visible; lo oculta si el visor sale de pantalla
        if (this._tocPlace) {
            window.removeEventListener('scroll', this._tocPlace, true);
            window.removeEventListener('resize', this._tocPlace);
        }
        const place = () => {
            if (!toc.isConnected) {
                if (this._tocPlace === place) clearInterval(this._tocTimer);
                window.removeEventListener('scroll', place, true);
                window.removeEventListener('resize', place);
                return;
            }
            const vh = window.innerHeight;
            const fs = viewer.classList.contains('fullscreen-song');
            if (fs) {
                // Focus: top right corner of the song area, beside the Mixer panel when it is open
                const f = viewer.getBoundingClientRect();
                toc.style.display = 'flex';
                toc.style.zIndex = '10000';
                toc.style.top = f.top + 8 + 'px';
                toc.style.maxHeight = Math.max(60, f.height - 16) + 'px';
                toc.style.left = Math.max(8, f.right - toc.offsetWidth - 20) + 'px';
                return;
            }
            toc.style.zIndex = '50';
            const r = viewer.getBoundingClientRect();
            if (r.width === 0 || r.bottom < 60 || r.top > vh - 60) { toc.style.display = 'none'; return; }
            toc.style.display = 'flex';
            const top = Math.max(r.top + 6, 8);
            toc.style.top = top + 'px';
            toc.style.maxHeight = Math.max(60, Math.min(vh - 8, r.bottom - 6) - top) + 'px';
            toc.style.left = Math.max(8, r.left + viewer.clientWidth - toc.offsetWidth - 6) + 'px'; // clear of the scroll bar
        };
        this._tocPlace = place;
        this._tocSize?.disconnect();
        this._tocSize = new ResizeObserver(place);
        [viewer, viewer.parentNode, ...viewer.parentNode.children].forEach(el => this._tocSize.observe(el)); // also what sits above the song
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        clearInterval(this._tocTimer);
        this._tocTimer = setInterval(place, 250); // safety net: whatever moves the song, the index follows
        place();
    },

    _updateTransposeLabels() {
        const st = this._semitoneShift || 0;
        const text = st > 0 ? `+${st}` : `${st}`;
        const lbl = document.getElementById('lib-transpose-label');
        if (lbl) lbl.textContent = text;
        Focus.paint();
    }
};

// ================= CLOUD SYNC =================
function initCloudSync() {
    const btnSaveKeys = document.getElementById('btnSaveApiKeys');
    if(btnSaveKeys) {
        document.getElementById('api-key-github').value = ghPat() || '';

        btnSaveKeys.addEventListener('click', () => {
            setGhPat(document.getElementById('api-key-github').value.trim());
            showTokenState();
            EventsSync.sync();
            if (ghPat()) syncPush(); else updateSyncStatus('Token removed');
            btnSaveKeys.innerText = 'Saved!';
            btnSaveKeys.style.background = '#00ffcc';
            btnSaveKeys.style.color = 'var(--on-accent)';
            setTimeout(() => {
                btnSaveKeys.innerText = 'Save';
                btnSaveKeys.style.background = '';
                btnSaveKeys.style.color = '';
            }, 2000);
        });
    }

    if(typeof RepertoireSync !== 'undefined') {
        RepertoireSync.loadIndex();
    }
}


const RepertoireSync = {
    repoPath: 'jcgit-coding/casio-ct-s500-controller',
    allSongs: [],
    
    async loadIndex() {
        const container = document.getElementById('cloud-song-list-container');
        try {
            const res = await fetch('library/index.json?v=' + Date.now());
            if(!res.ok) throw new Error('No index found');
            const songs = await res.json();
            this.allSongs = Array.isArray(songs) ? songs : [];
            this.renderSongList(this.allSongs);
            this.initSearchFilter();
            EventsMgr.render(); // the events were drawn before the titles arrived
        } catch(e) {
            console.error('Error loading catalogue:', e);
            if (container) container.innerHTML = "<div style='color:var(--text-muted); font-size:12px; padding:10px;'>No songs found in database yet.</div>";
        }
    },

    _activeArtist: null,

    initSearchFilter() {
        const input = document.getElementById('lib-song-search-filter');
        if (!input || input._bound) return;
        input._bound = true;
        input.addEventListener('input', () => {
            const q = input.value.trim().toLowerCase();
            this._searchToken = (this._searchToken || 0) + 1; // lyrics still loading for what was typed before are dropped
            if (!q) {
                // Sin búsqueda: volver a la pantalla de artistas (o del artista activo)
                if (this._activeArtist) {
                    const songs = this.allSongs.filter(s => s.artist === this._activeArtist);
                    this._renderArtistSongs(this._activeArtist, songs);
                } else {
                    this.renderSongList(this.allSongs);
                }
            } else {
                // Búsqueda activa: mostrar resultados planos agrupados por artista
                const norm = t => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
                const qn = norm(q);
                const filtered = this.allSongs.filter(s =>
                    norm(s.title).includes(qn) || norm(s.artist).includes(qn)
                );
                this._renderSearchResults(filtered, q);
                // Búsqueda también en la letra (desde 3 letras): el índice se baja una sola vez
                if (qn.length >= 3) {
                    const token = this._searchToken;
                    this._loadLyricsIndex().then(idx => {
                        if (token !== this._searchToken || !idx) return;
                        const qw = qn.replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
                        if (qw.length < 3) return;
                        const have = new Set(filtered.map(s => s.id));
                        const byLyric = this.allSongs.filter(s => !have.has(s.id) && idx[s.id] && idx[s.id].includes(qw));
                        if (!byLyric.length) return;
                        this._renderSearchResults(filtered.concat(byLyric), q, new Set(byLyric.map(s => s.id)));
                    });
                }
            }
        });
    },

    // Índice de letras (library/lyrics-index.json, se genera con scripts/build_lyrics_index.js)
    _loadLyricsIndex() {
        if (!this._lyricsPromise) {
            this._lyricsPromise = fetch('library/lyrics-index.json?v=' + Date.now())
                .then(r => r.ok ? r.json() : null)
                .catch(() => null);
        }
        return this._lyricsPromise;
    },

    // Pantalla 1: lista de artistas
    renderSongList(songs) {
        const wrap = document.getElementById('cloud-song-list-container');
        if (!wrap) return;
        this._activeArtist = null;

        if (!songs || songs.length === 0) {
            wrap.innerHTML = "<div style='color:var(--text-muted);font-size:12px;padding:10px;'>No songs in the library.</div>";
            alphaIndex(wrap);
            return;
        }

        // Recientes
        this._loadRecents();
        let recentsHtml = '';
        if (this._recentIds?.length) {
            const recents = this._recentIds
                .map(id => songs.find(s => s.id === id))
                .filter(Boolean);
            if (recents.length) {
                recentsHtml = `<div style="margin-bottom:14px;">
                    <div class="lib-group">Recent</div>
                    ${recents.map(s => `
                        <button type="button" class="lib-row" data-song="${escHtml(s.id)}" onclick="RepertoireSync.openSong('${jsArg(s.id)}')">
                            <b>${escHtml(s.title)}</b><small>${escHtml(s.artist)}</small>
                        </button>`).join('')}
                </div>`;
            }
        }

        const byArtist = {};
        songs.forEach(s => {
            const a = s.artist || 'Unknown artist';
            if (!byArtist[a]) byArtist[a] = [];
            byArtist[a].push(s);
        });
        const sorted = Object.keys(byArtist).sort((a, b) => a.localeCompare(b, 'es'));

        wrap.innerHTML = recentsHtml + sorted.map(artist => {
            const count = byArtist[artist].length;
            const initial = escHtml(artist[0].toUpperCase());
            const aid = 'art-' + artist.replace(/[^a-z0-9]/gi, '_');
            return `<div id="${aid}" data-l="${alphaOf(artist)}" style="margin-bottom:4px;">
                <div onclick="RepertoireSync._openArtist('${jsArg(artist)}',event)"
                     style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;
                            background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.07);
                            cursor:pointer;transition:background .12s;user-select:none;"
                     onmouseover="this.style.background='rgba(255,255,255,0.09)'"
                     onmouseout="this.style.background='rgba(255,255,255,0.04)'">
                    <span style="width:28px;height:28px;border-radius:50%;background:rgba(var(--accent-rgb,0,255,204),0.15);
                                 display:flex;align-items:center;justify-content:center;flex-shrink:0;
                                 font-size:12px;font-weight:800;color:var(--accent);">${initial}</span>
                    <span style="flex:1;font-size:13px;font-weight:700;color:var(--text);">${escHtml(artist)}</span>
                    <span style="font-size:12px;font-weight:600;color:var(--text-muted);background:rgba(255,255,255,0.06);
                                 padding:2px 7px;border-radius:10px;">${count}</span>
                    <span style="font-size:14px;color:var(--text-muted);opacity:0.5;">›</span>
                </div>
            </div>`;
        }).join('');

        alphaIndex(wrap);
        RepertorioApp.markOpen();
    },

    // Pantalla 2: canciones de un artista
    _openArtist(artist) {
        this._activeArtist = artist;
        const songs = this.allSongs.filter(s => s.artist === artist);
        this._renderArtistSongs(artist, songs);
    },

    _renderArtistSongs(artist, songs) {
        const wrap = document.getElementById('cloud-song-list-container');
        if (!wrap) return;
        wrap.innerHTML = `
            <div class="lib-head" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 0 10px;border-bottom:1px solid var(--line);margin-bottom:8px;position:sticky;top:0;background:var(--card-bg);z-index:2;">
                <button type="button" class="btn" onclick="RepertoireSync._backToArtists()">‹ Artists</button>
                <span style="font-size:13px;font-weight:800;color:var(--text);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(artist)}</span>
                <span style="font-size:12px;color:var(--text-muted);">${songs.length} songs</span>
                ${songs.length ? `<button type="button" class="btn" style="flex:1 0 100%;" title="Open Focus with all these songs in random order. The list is temporary: no event is saved" onclick="EventsMgr.startRandom('${jsArg(artist)}')">Random Focus</button>` : ''}
            </div>
            ${songs.length === 0
                ? "<div style='color:var(--text-muted);font-size:12px;padding:10px;'>No songs.</div>"
                : songs.map(s => `
                    <div class="lib-pair" data-l="${alphaOf(s.title)}">
                        <button type="button" class="lib-row" data-song="${escHtml(s.id)}" onclick="RepertoireSync.openSong('${jsArg(s.id)}')"><b>${escHtml(s.title)}</b></button>
                        <button type="button" class="btn" title="Add to an event" aria-label="Add to an event" onclick="EventsMgr.askAdd('${jsArg(s.id)}')">+</button>
                    </div>`).join('')}`;
        alphaIndex(wrap);
        RepertorioApp.markOpen();
    },

    _backToArtists() {
        const input = document.getElementById('lib-song-search-filter');
        if (input) input.value = '';
        this.renderSongList(this.allSongs);
    },

    // Búsqueda activa: resultados planos agrupados
    _renderSearchResults(songs, q, lyricIds) {
        const wrap = document.getElementById('cloud-song-list-container');
        if (!wrap) return;
        if (!songs.length) {
            wrap.innerHTML = "<div style='color:var(--text-muted);font-size:12px;padding:10px;'>No results.</div>";
            alphaIndex(wrap);
            return;
        }

        const hl = txt => {
            // Escape text AND query: the <mark> is the only HTML that survives (A1).
            const re = new RegExp(`(${escHtml(q).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')})`, 'gi');
            return escHtml(txt).replace(re, `<mark style="background:rgba(var(--accent-rgb,0,255,204),0.25);color:var(--text);border-radius:2px;">$1</mark>`);
        };

        const byArtist = {};
        songs.forEach(s => {
            const a = s.artist || 'Unknown artist';
            if (!byArtist[a]) byArtist[a] = [];
            byArtist[a].push(s);
        });
        const sorted = Object.keys(byArtist).sort((a,b) => a.localeCompare(b,'es'));

        wrap.innerHTML = sorted.map(artist => `
            <div style="margin-bottom:12px;" data-l="${alphaOf(artist)}">
                <div class="lib-group">${hl(artist)}</div>
                ${byArtist[artist].map(s => `
                    <button type="button" class="lib-row" data-song="${escHtml(s.id)}" onclick="RepertoireSync.openSong('${jsArg(s.id)}')">
                        <b>${hl(s.title)}</b>${lyricIds && lyricIds.has(s.id) ? '<small>in lyrics</small>' : ''}
                    </button>`).join('')}
            </div>`).join('');
        alphaIndex(wrap);
        RepertorioApp.markOpen();
    },

    _recentIds: null,

    _loadRecents() {
        try { this._recentIds = JSON.parse(localStorage.getItem('casio_recents') || '[]'); } catch { this._recentIds = []; }
    },

    _saveRecent(id) {
        if (!this._recentIds) this._loadRecents();
        this._recentIds = [id, ...this._recentIds.filter(x => x !== id)].slice(0, 8);
        try { localStorage.setItem('casio_recents', JSON.stringify(this._recentIds)); } catch {}
    },

    async openSong(id, versionFile) {
        const turn = this._openTurn = (this._openTurn || 0) + 1;
        if (EventsMgr.random && !EventsMgr.random.songs.some(s => s.id === id)) EventsMgr.random = null; // a song from elsewhere ends the random list
        try {
            const metaRes = await fetch(`library/${id}/meta.json?v=` + Date.now());
            let meta = { title: 'Song', artist: 'Artist', original_key: 'C', versions: [] };
            if (metaRes.ok) meta = { ...meta, ...await metaRes.json() };

            // Determine which file to load
            const first = meta.versions?.length ? meta.versions[0].file : 'chords.txt';
            let file = versionFile || first;
            let res  = await fetch(`library/${id}/${file}?v=` + Date.now());
            // An event may ask for a version that is not imported yet: open the first one meanwhile.
            if (!res.ok && file !== first) res = await fetch(`library/${id}/${file = first}?v=` + Date.now());
            if (!res.ok) throw new Error('File not found: ' + file);
            const text = await res.text();
            if (turn !== this._openTurn) return; // another song was asked for meanwhile

            RepertorioApp._pendingSongId  = id;
            RepertorioApp._songMeta       = meta;
            RepertorioApp._activeVersion  = file;
            RepertorioApp.setSong(meta.title, meta.artist, text, meta.original_key);
            document.getElementById('lib-chords-view').scrollTop = 0; // a new song starts at the top
            // Phone: go to the song (it sits below the list, or beside it when the phone is on its side)
            const view = document.getElementById('lib-chords-view');
            if (matchMedia('(max-width: 768px), (max-height: 500px)').matches && !view.classList.contains('fullscreen-song')) view.closest('.main-col')?.scrollIntoView({ block: 'start' });

            RepertorioApp.restoreShift(id); // the event's, or the one chosen since

            // Show version picker if multiple versions exist
            this._renderVersionPicker(id, meta, file);

            // Save to recents
            this._saveRecent(id);
            syncLibUrl({ song: id, ver: versionFile || null, trn: RepertorioApp._semitoneShift || null });
            YouTubeSync?.onSongOpen(id, meta);
        } catch(e) {
            if (turn !== this._openTurn) return;
            console.error(e);
            alert('Error loading song: ' + e.message);
        }
    },

    _renderVersionPicker(id, meta, activeFile) {
        let picker = document.getElementById('_version-picker');
        const versions = meta.versions || [];

        if (!versions.length || versions.length < 2) {
            if (picker) picker.remove();
            return;
        }

        if (!picker) {
            picker = document.createElement('div');
            picker.id = '_version-picker';
            const viewer = document.getElementById('lib-chords-view');
            viewer?.parentNode?.insertBefore(picker, viewer);
        }

        const site = f => f.includes('cifraclub') ? 'Cifraclub' : f.includes('lacuerda') ? 'Lacuerda' : 'Manual';
        picker.innerHTML = `<b>Version:</b>` +
            versions.map((v, i) => {
                const isActive = v.file === activeFile;
                const ratingStr = v.rating ? ` · ${v.rating}★ (${v.votes})` : '';
                const linkHtml = v.source
                    ? ` <a href="${safeUrl(v.source)}" target="_blank" rel="noopener"
                           title="View on lacuerda.net"
                           onclick="event.stopPropagation()"><span class="material-symbols-outlined" style="font-size:14px;">open_in_new</span></a>`
                    : '';
                return `<span>
                    <button type="button" class="btn${isActive ? ' btn-primary' : ''}" onclick="RepertoireSync.openSong('${jsArg(id)}','${jsArg(v.file)}')">
                        ${v.name ? escHtml(v.name) : site(v.file) + ' v' + (v.file.match(/_v(\d+)/)?.[1] || i + 1)}${escHtml(ratingStr)}
                    </button>${linkHtml}</span>`;
            }).join('');
    }
};
window.RepertoireSync = RepertoireSync;

// ================= A-Z INDEX =================
// Always beside the lists of songs and events, also while searching. Each block of a list says its letter in data-l;
// the letters with nothing under them are dimmed.
const alphaOf = t => { const c = (t || '').trim().normalize('NFD')[0]?.toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '#'; };
const _alphaSize = new ResizeObserver(all => all.forEach(({ target: w }) => { if (w.clientHeight) w.style.setProperty('--alpha-h', w.clientHeight / 27 + 'px'); }));
function alphaIndex(wrap) {
    const used = new Set([...wrap.querySelectorAll('[data-l]')].map(x => x.dataset.l)), idx = document.createElement('div');
    idx.className = 'alpha-index';
    idx.innerHTML = '<div>' + [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'].map(l => used.has(l) ? `<button type="button" aria-label="Go to ${l}">${l}</button>` : `<span>${l}</span>`).join('') + '</div>';
    idx.addEventListener('click', e => {
        const l = e.target.closest('button')?.textContent, to = l && wrap.querySelector(`[data-l="${l}"]`);
        if (to) wrap.scrollTo({ top: wrap.scrollTop + to.getBoundingClientRect().top - wrap.getBoundingClientRect().top - (wrap.querySelector('.lib-head')?.offsetHeight || 0) });
    });
    wrap.classList.add('has-alpha');
    wrap.prepend(idx);
    _alphaSize.observe(wrap);
}

// ================= EVENTS MANAGER =================
const EventsMgr = {
    activeEventId: null,
    random: null, // practice list of one artist, never saved; while it lasts it takes the place of the active event

    current() { return this.random || this.getAll().find(e => e.id === this.activeEventId); },

    async startRandom(artist) {
        const songs = RepertoireSync.allSongs.filter(s => s.artist === artist).map(s => ({ id: s.id, versionFile: null }));
        if (!songs.length) return;
        const now = RepertorioApp.currentSong?._id;
        for (let i = songs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [songs[i], songs[j]] = [songs[j], songs[i]]; }
        if (songs.length > 1 && songs[0].id === now) songs.push(songs.shift()); // start with a different song
        this.random = { id: 'random-' + Date.now(), name: 'Random · ' + artist, songs };
        await RepertoireSync.openSong(songs[0].id);
        Focus.show(true);
    },


    // What this device shows; every change goes through EventsSync.change (events-sync.js).
    getAll: () => EventsSync.view(),

    async init() {
        document.getElementById('lib-btn-add-event')?.addEventListener('click', () => this.promptCreate());
        document.getElementById('lib-date-picker')?.addEventListener('change', () => this.render());
        // Por defecto se muestran TODOS los eventos; la fecha es solo un filtro opcional
        document.getElementById('lib-btn-clear-date')?.addEventListener('click', () => {
            const dp = document.getElementById('lib-date-picker');
            if (dp) dp.value = '';
            this.render();
        });
        this.render();
        await EventsSync.init();
    },

    promptCreate() {
        // Sin fecha elegida, el evento nuevo se crea con la fecha de hoy
        const t = new Date();
        const today = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
        const date = document.getElementById('lib-date-picker')?.value || today;
        const name = prompt(`Event name (${date}):`);
        if (!name || !name.trim()) return null;
        const id = 'evt_' + Date.now();
        EventsSync.change({ type: 'create', evt: id, event: { id, name: name.trim(), date, songs: [] } });
        return id;
    },

    render() {
        const list = document.getElementById('lib-event-list');
        if (!list) return;
        const dateFilter = document.getElementById('lib-date-picker')?.value;
        let events = this.getAll();
        if (dateFilter) events = events.filter(e => e.date === dateFilter);
        // Todos: del más reciente al más antiguo; con fecha elegida: por nombre
        events.sort((a, b) => (dateFilter ? 0 : b.date.localeCompare(a.date)) || a.name.localeCompare(b.name));

        if (!events.length) {
            list.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:12px;">
                No events${dateFilter ? ' for this date' : ''}.<br>
                Click + to create one.
            </div>`;
            alphaIndex(list);
            return;
        }

        const allSongs = RepertoireSync.allSongs;
        list.innerHTML = events.map(evt => {
            const isActive = this.activeEventId === evt.id;
            const evtSongs = (evt.songs || []).map(s => typeof s === 'string' ? { id: s, versionFile: null, transpose: 0 } : s);
            const songsHTML = isActive ? (evtSongs.length ? evtSongs.map((entry, i) => {
                const sid   = entry.id;
                const meta  = allSongs.find(s => s.id === sid);
                const title = meta ? meta.title : sid;
                const artist = meta ? meta.artist : '';
                const verLabel = entry.versionFile
                    ? ` · <span style="color:var(--accent);font-size:12px;">${escHtml(entry.versionFile.replace(/chords_|\.txt/g,''))}</span>` : '';
                return `<div class="lib-pair">
                    <button type="button" class="lib-row lib-two" data-song="${escHtml(sid)}" onclick="RepertoireSync.openSong('${jsArg(sid)}','${jsArg(entry.versionFile||'')}')">
                        <i>${i+1}</i><span><b>${escHtml(title)}${verLabel}</b><small>${escHtml(artist)}</small></span>
                    </button>
                    <button type="button" class="btn lib-x" onclick="EventsMgr.removeSong('${jsArg(evt.id)}','${jsArg(sid)}')" title="Remove from the event" aria-label="Remove from the event">✕</button>
                </div>`;
            }).join('') : `<div style="padding:8px;text-align:center;font-size:12px;color:var(--text-muted);">No songs yet.</div>`) : '';

            return `<div${isActive ? ' id="lib-event-on"' : ''} data-l="${alphaOf(evt.name)}" style="border-radius:10px;border:1px solid ${isActive ? 'var(--accent)' : 'var(--line)'};overflow:hidden;margin-bottom:6px;">
                <div style="display:flex;align-items:center;padding:6px 6px 6px 12px;cursor:pointer;background:var(--input-bg);gap:12px;"
                     onclick="EventsMgr.toggleActive('${jsArg(evt.id)}')">
                    <div style="flex:1;">
                        <div style="font-weight:700;font-size:13px;color:${isActive ? 'var(--accent)' : 'var(--text)'};">${escHtml(evt.name)}</div>
                        <div style="font-size:12px;color:var(--text-muted);">${escHtml(evt.date)} · ${evt.songs.length} ${evt.songs.length !== 1 ? 'songs' : 'song'}${EventsSync.held(evt.id) ? ' · Only on this device' : ''}</div>
                    </div>
                    <span style="font-size:12px;color:var(--text-muted);">${isActive ? '▲' : '▼'}</span>
                    <button type="button" class="btn lib-x" onclick="event.stopPropagation();EventsMgr.deleteEvent('${jsArg(evt.id)}')" title="Delete event" aria-label="Delete event">✕</button>
                </div>
                ${isActive ? `<div style="padding:8px;">${songsHTML}
                    ${EventsSync.held(evt.id) ? `<button type="button" class="btn" style="width:100%;" onclick="EventsSync.share('${jsArg(evt.id)}')">Share with my devices</button>` : ''}
                    <div style="margin-top:6px;padding:6px;text-align:center;font-size:12px;color:var(--text-muted);border:1px dashed rgba(255,255,255,0.12);border-radius:6px;">
                        Open a song in Songs and tap <b style="color:var(--accent);">+ Add</b>
                    </div>
                </div>` : ''}
            </div>`;
        }).join('');
        alphaIndex(list);
        RepertorioApp.markOpen();
    },

    toggleActive(id) {
        if (this.random) { this.random = null; this.activeEventId = id || this.activeEventId; } // back to the events
        else this.activeEventId = this.activeEventId === id ? null : id;
        syncLibUrl({ event: this.activeEventId || null });
        this.render();
        RepertoireSync.renderSongList(RepertoireSync.allSongs);
        // Refresh banner in viewer
        if (RepertorioApp.currentSong) {
            const { title, artist, rawText, originalKey, _id } = RepertorioApp.currentSong;
            RepertorioApp._pendingSongId = _id;
            RepertorioApp.setSong(title, artist, rawText, originalKey);
            RepertorioApp.restoreShift(_id);
        }
        Focus.paint();
    },

    // Asks which event gets the song: the active one first, then from the newest to the oldest.
    askAdd(songId) {
        if (!songId) return;
        let box = document.getElementById('lib-add-dialog');
        if (!box) {
            box = document.createElement('dialog');
            box.id = 'lib-add-dialog';
            box.setAttribute('aria-labelledby', 'lib-add-title');
            document.body.appendChild(box);
            box.addEventListener('click', e => {
                if (e.target === box || e.target.closest('[data-close]')) return box.close();
                const b = e.target.closest('[data-evt], [data-new]');
                if (!b || box.dataset.done) return;
                const id = b.dataset.evt || this.promptCreate();
                if (!id || !this.addSong(box.dataset.song, id)) return;
                box.dataset.done = '1';
                this._paintAdd(box, id);
                setTimeout(() => box.close(), 900); // long enough to see the check mark
            });
        }
        box.dataset.song = songId;
        delete box.dataset.done;
        this._paintAdd(box);
        box.showModal();
        box.querySelector('.lib-add-list').scrollTop = 0;
    },

    _paintAdd(box, addedTo) {
        const song = box.dataset.song, how = this._howItLooks(song), t = how.transpose;
        const events = this.getAll().sort((a, b) => (b.id === this.activeEventId) - (a.id === this.activeEventId) || b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
        box.innerHTML = `<div>
            <h2 id="lib-add-title">Add to event</h2>
            <p>${escHtml(RepertoireSync.allSongs.find(s => s.id === song)?.title || song)}${t ? ` · Transpose ${t > 0 ? '+' + t : t}` : ''}</p>
            <div class="lib-add-list">${events.map(e => {
                const has = (e.songs || []).some(s => (s.id || s) === song), n = (e.songs || []).length;
                return `<button type="button" class="lib-row lib-two${e.id === addedTo ? ' on' : ''}" data-evt="${escHtml(e.id)}"${has ? ' disabled' : ''}>
                    <span><b>${escHtml(e.name)}</b><small>${e.id === this.activeEventId ? 'Active · ' : ''}${escHtml(e.date)} · ${n} ${n === 1 ? 'song' : 'songs'}</small></span>${has ? `<em>✓ ${e.id === addedTo ? 'Added' : 'Already in'}</em>` : ''}
                </button>`;
            }).join('') || '<p>No events yet.</p>'}</div>
            <div class="lib-add-end"><button type="button" class="btn" data-new>+ New event</button><button type="button" class="btn" data-close>Cancel</button></div>
        </div>`;
    },

    // The open song is saved as it looks now (version and transpose); any other one, as it comes.
    _howItLooks(songId) {
        const open = RepertorioApp.currentSong?._id === songId;
        return { versionFile: open ? RepertorioApp._activeVersion || null : null, transpose: open ? RepertorioApp._semitoneShift || 0 : 0 };
    },

    addSong(songId, eventId) {
        const evt = this.getAll().find(e => e.id === eventId);
        if (!songId || !evt || (evt.songs || []).some(s => (s.id || s) === songId)) return false;
        RepertorioApp._shifts.delete(eventId + '|' + songId);
        EventsSync.change({ type: 'add', evt: eventId, song: { id: songId, ...this._howItLooks(songId) } });
        return true;
    },

    removeSong(eventId, songId) {
        if (!confirm('Remove this song from the event on all your devices?')) return;
        EventsSync.change({ type: 'remove', evt: eventId, song: songId });
    },

    deleteEvent(id) {
        const name = this.getAll().find(e => e.id === id)?.name || '';
        if (!confirm(`Delete the event "${name}" on all your devices?`)) return;
        const wasActive = this.activeEventId === id;
        EventsSync.change({ type: 'delete', evt: id });
        if (wasActive) RepertoireSync.renderSongList(RepertoireSync.allSongs);
    }
};
window.EventsMgr = EventsMgr;

initCloudSync();

document.addEventListener('DOMContentLoaded', async () => {
    RepertorioApp.init();
    YouTubeSync.init();
    await EventsMgr.init();
    const p = new URLSearchParams(window.location.search);
    const urlEvt = p.get('event');
    if (urlEvt && EventsMgr.getAll().some(e => e.id === urlEvt)) {
        EventsMgr.activeEventId = urlEvt;
        EventsMgr.render();
        RepertoireSync.renderSongList(RepertoireSync.allSongs);
    }
    const urlSong = p.get('song');
    if (urlSong) {
        await RepertoireSync.openSong(urlSong, p.get('ver') || '');
        const urlTrn = parseInt(p.get('trn'), 10);
        if (!Number.isNaN(urlTrn) && urlTrn !== RepertorioApp._semitoneShift) {
            RepertorioApp._semitoneShift = Math.max(-12, Math.min(12, urlTrn));
            RepertorioApp._applyTransposeShift();
        }
    }
});



const btnSaveCloud = document.getElementById('lib-btn-save-cloud');
if (btnSaveCloud) {
    btnSaveCloud.addEventListener('click', async () => {
        const pat = ghPat();
        if (!pat) {
            alert("Add your GitHub token in Settings to save to the cloud.");
            openSettings('setGithub');
            return;
        }
        
        if (!RepertorioApp.currentSong || !RepertorioApp.currentSong.title) {
            return alert("No active song loaded to save.");
        }
        
        const title = RepertorioApp.currentSong.title;
        const artist = RepertorioApp.currentSong.artist;
        const rawText = RepertorioApp.currentSong.rawText || '';
        const id = title.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Date.now().toString().slice(-4);
        
        btnSaveCloud.innerText = "Saving...";
        btnSaveCloud.disabled = true;
        
        try {
            // 1. Guardar meta.json
            const metaStr = JSON.stringify({ id, title, artist, original_key: "C", genre: "" }, null, 2);
            await fetch(`https://api.github.com/repos/${RepertoireSync.repoPath}/contents/library/${id}/meta.json`, {
                method: 'PUT',
                headers: { 'Authorization': `token ${pat}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: `Add ${title} meta`,
                    content: btoa(unescape(encodeURIComponent(metaStr)))
                })
            });
            
            // 2. Guardar chords.txt
            await fetch(`https://api.github.com/repos/${RepertoireSync.repoPath}/contents/library/${id}/chords.txt`, {
                method: 'PUT',
                headers: { 'Authorization': `token ${pat}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: `Add ${title} chords`,
                    content: btoa(unescape(encodeURIComponent(rawText)))
                })
            });
            
            // 3. Actualizar index.json
            const idxRes = await fetch(`https://api.github.com/repos/${RepertoireSync.repoPath}/contents/library/index.json`);
            const idxData = await idxRes.json();
            const idxContent = JSON.parse(decodeURIComponent(escape(atob(idxData.content))));
            
            idxContent.push({ id, title, artist });
            
            await fetch(`https://api.github.com/repos/${RepertoireSync.repoPath}/contents/library/index.json`, {
                method: 'PUT',
                headers: { 'Authorization': `token ${pat}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: `Update library index with ${title}`,
                    content: btoa(unescape(encodeURIComponent(JSON.stringify(idxContent, null, 2)))),
                    sha: idxData.sha
                })
            });
            
            alert("Song saved to your cloud library successfully!");
            RepertoireSync.loadIndex();
            
        } catch(e) {
            console.error(e);
            alert("Error saving to GitHub. Please check your GitHub Token and permissions.");
        } finally {
            btnSaveCloud.innerText = "Save to Cloud";
            btnSaveCloud.disabled = false;
        }
    });
}

// ─── LacuerdaImport ────────────────────────────────────────────────────────
const LacuerdaImport = (() => {
    const LOCAL_URL = 'http://localhost:7373';
    const REPO = 'jcgit-coding/casio-ct-s500-controller';
    const WORKFLOW = 'lacuerda-import.yml';

    function openPanel() {
        const panel = document.getElementById('lacuerda-import-panel');
        if (panel) panel.style.display = 'flex';
        const log = document.getElementById('lacuerda-import-log');
        if (log) log.textContent = '';
        const status = document.getElementById('lacuerda-import-status');
        if (status) { status.textContent = ''; status.className = ''; }
    }

    function closePanel() {
        const panel = document.getElementById('lacuerda-import-panel');
        if (panel) panel.style.display = 'none';
    }

    function log(text, cls) {
        const el = document.getElementById('lacuerda-import-log');
        if (!el) return;
        const line = document.createElement('div');
        line.textContent = text;
        if (cls) line.className = cls;
        el.appendChild(line);
        el.scrollTop = el.scrollHeight;
    }

    function setStatus(text, cls) {
        const el = document.getElementById('lacuerda-import-status');
        if (!el) return;
        el.textContent = text;
        el.className = cls || '';
    }

    async function run() {
        const artist = (document.getElementById('lacuerda-input-artist') || {}).value || '';
        const displayName = (document.getElementById('lacuerda-input-displayname') || {}).value || '';
        const artistId = (document.getElementById('lacuerda-input-artistid') || {}).value || '';
        const song = ((document.getElementById('lacuerda-input-song') || {}).value || '').trim();

        if (!artist.trim()) { alert('Enter the artist slug'); return; }

        const btn = document.getElementById('lacuerda-btn-import');
        if (btn) btn.disabled = true;

        const logEl = document.getElementById('lacuerda-import-log');
        if (logEl) logEl.textContent = '';
        setStatus('Connecting…', '');

        // Detectar servidor local
        let localOk = false;
        try {
            const r = await fetch(LOCAL_URL + '/status', { signal: AbortSignal.timeout(1500) });
            if (r.ok) localOk = true;
        } catch (_) {}

        if (localOk) {
            await runLocal(artist.trim(), displayName.trim(), artistId.trim(), song);
        } else {
            await runRemote(artist.trim(), displayName.trim(), artistId.trim(), song);
        }

        if (btn) btn.disabled = false;
    }

    async function runLocal(artist, displayName, artistId, song) {
        setStatus('Using local server…', '');
        try {
            const body = { artist };
            if (displayName) body.displayName = displayName;
            if (artistId) body.artistId = artistId;
            if (song) body.song = song;
            const r = await fetch(LOCAL_URL + '/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
            if (!r.ok) { const t = await r.text(); throw new Error(t); }

            setStatus('Importing…', '');
            const es = new EventSource(LOCAL_URL + '/progress');
            es.onmessage = (e) => {
                const data = JSON.parse(e.data);
                if (data.done) {
                    es.close();
                    setStatus('✅ Finished — reload Library', 'li-ok');
                    log('─── Import complete ───', 'li-ok');
                } else if (data.type === 'error') {
                    log('⚠ ' + data.text, 'li-err');
                } else if (data.text) {
                    log(data.text);
                }
            };
            es.onerror = () => {
                es.close();
                setStatus('⚠ SSE connection interrupted', 'li-err');
            };
        } catch (err) {
            setStatus('Error: ' + err.message, 'li-err');
        }
    }

    async function runRemote(artist, displayName, artistId, song) {
        const pat = ghPat();
        if (!pat) {
            setStatus('⚠ GitHub token missing. Save it in Settings.', 'li-err');
            return;
        }
        setStatus('Sending to GitHub Actions…', '');
        const inputs = { artist };
        if (displayName) inputs.display_name = displayName;
        if (artistId) inputs.artist_id = artistId;
        if (song) inputs.song = song;
        try {
            const r = await fetch(
                `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
                {
                    method: 'POST',
                    headers: { 'Authorization': 'token ' + pat, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ref: 'main', inputs })
                }
            );
            if (r.status === 204) {
                setStatus(`✅ Started on GitHub — ${song ? 'about 2 min' : 'one song takes 15–30 s, a whole artist can take over an hour'}; then reload Library`, 'li-ok');
                log('Import running in GitHub Actions.');
                log('When it finishes, reload Library to see the songs.');
            } else {
                const t = await r.text();
                throw new Error(r.status + ': ' + t);
            }
        } catch (err) {
            setStatus('Error: ' + err.message, 'li-err');
        }
    }

    // A link can bring the panel filled in: ?view=library&import=<artist>&importSong=<song>. The player presses Import.
    function openFromLink() {
        const q = new URLSearchParams(location.search), artist = q.get('import');
        if (!artist) return;
        document.getElementById('lacuerda-input-artist').value = artist;
        document.getElementById('lacuerda-input-song').value = q.get('importSong') || '';
        openPanel();
        syncLibUrl({ import: null, importSong: null }); // a reload does not open it again
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openFromLink); else openFromLink();

    return { openPanel, closePanel, run };
})();


// ================= YOUTUBE SYNC PLAYER =================
const YouTubeSync = {
    player: null,
    _apiLoaded: false,
    _apiReady: false,
    _pendingId: null,
    _timer: null,
    _currentSongId: null,
    _currentMeta: null,
    _scrollSpeed: 1.0,
    _anchorTime: 0,
    _anchorScroll: 0,
    _lastAutoScroll: null,

    init() {
        document.getElementById('lib-btn-yt')?.addEventListener('click', () => {
            const bar = document.getElementById('lib-yt-bar');
            if (!bar) return;
            const show = bar.style.display === 'none';
            bar.style.display = show ? 'flex' : 'none';
            if (show) this._ensureApi();
        });
        document.getElementById('lib-yt-load')?.addEventListener('click', () => {
            const val = document.getElementById('lib-yt-input')?.value || '';
            const vid = this.parseId(val);
            if (!vid) return alert('Paste a valid YouTube link or ID.');
            this._saveLink(this._currentSongId, vid);
            this.loadVideo(vid, true);
        });
        document.getElementById('lib-yt-play')?.addEventListener('click', () => this.togglePlay());
        document.getElementById('lib-yt-match-key')?.addEventListener('click', () => this.matchChartKeyToVideo());
        document.getElementById('lib-yt-match-casio')?.addEventListener('click', () => this.matchCasioToVideo());
        document.getElementById('lib-yt-spd-down')?.addEventListener('click', () => this._stepSpeed(-0.25));
        document.getElementById('lib-yt-spd-up')?.addEventListener('click', () => this._stepSpeed(+0.25));
    },

    _stepSpeed(delta) {
        this._scrollSpeed = Math.min(2.5, Math.max(0.5, Math.round((this._scrollSpeed + delta) * 100) / 100));
        const lbl = document.getElementById('lib-yt-spd-val');
        if (lbl) lbl.textContent = this._scrollSpeed.toFixed(2).replace(/\.00$/, '.0') + 'x';
        this._reanchor();
    },

    _getScrollPos() {
        const viewer = document.getElementById('lib-chords-view');
        if (!viewer) return 0;
        return viewer.classList.contains('fullscreen-song') ? viewer.scrollTop : window.scrollY;
    },

    _reanchor() {
        if (this.player && typeof this.player.getCurrentTime === 'function') {
            this._anchorTime = this.player.getCurrentTime() || 0;
        } else {
            this._anchorTime = 0;
        }
        this._anchorScroll = this._getScrollPos();
        this._lastAutoScroll = this._anchorScroll;
    },

    _keyIdx(k) {
        const map = { C:0, 'C#':1, Db:1, D:2, 'D#':3, Eb:3, E:4, F:5, 'F#':6, Gb:6, G:7, 'G#':8, Ab:8, A:9, 'A#':10, Bb:10, B:11 };
        const m = String(k || '').trim().match(/^([A-G][#b]?)/i);
        if (!m) return -1;
        const norm = m[1][0].toUpperCase() + (m[1][1] || '');
        return map[norm] ?? -1;
    },

    updateKeyStatus() {
        const info = document.getElementById('lib-yt-key-info');
        const btn = document.getElementById('lib-yt-match-key');
        const btnCasio = document.getElementById('lib-yt-match-casio');
        if (!info || !btn) return;
        const ytKey = this._currentMeta?.youtube_key;
        const origKey = this._currentMeta?.original_key || RepertorioApp.currentSong?.originalKey;
        const ytIdx = this._keyIdx(ytKey);
        const origIdx = this._keyIdx(origKey);
        if (ytIdx === -1 || origIdx === -1) {
            info.style.display = 'none';
            btn.style.display = 'none';
            if (btnCasio) btnCasio.style.display = 'none';
            return;
        }
        const curIdx = ((origIdx + (RepertorioApp._semitoneShift || 0)) % 12 + 12) % 12;
        let diff = (ytIdx - curIdx + 12) % 12;
        if (diff > 6) diff -= 12;
        if (diff === 0) {
            info.style.display = 'inline';
            info.style.color = '#166534';
            info.style.background = '#dcfce7';
            info.style.borderColor = '#15803d';
            info.textContent = `Same key as video (${ytKey})`;
            btn.style.display = 'none';
            if (btnCasio) btnCasio.style.display = 'none';
        } else {
            const sign = diff > 0 ? `+${diff}` : `${diff}`;
            info.style.display = 'inline';
            info.style.color = '#633900';
            info.style.background = '#fff1cc';
            info.style.borderColor = '#a16207';
            info.textContent = `Video in ${ytKey} (${sign} semitones)`;
            btn.style.display = 'inline-block';
            btn.textContent = `Match chart (${sign})`;
            btn.dataset.diff = String(diff);
            if (btnCasio && typeof window.Pitch?.setTranspose === 'function') {
                btnCasio.style.display = 'inline-block';
                btnCasio.textContent = `Match Casio (${sign})`;
                btnCasio.dataset.diff = String(diff);
            }
        }
    },

    matchCasioToVideo() {
        const btn = document.getElementById('lib-yt-match-casio');
        const diff = parseInt(btn?.dataset?.diff || '0', 10);
        if (!diff || typeof window.Pitch?.setTranspose !== 'function') return;
        window.Pitch.setTranspose(diff, 'youtube');
        const info = document.getElementById('lib-yt-key-info');
        if (info) {
            info.style.color = '#166534';
            info.style.background = '#dcfce7';
            info.style.borderColor = '#15803d';
            info.textContent = `Casio transposed (${diff > 0 ? '+' + diff : diff}) to match the video`;
        }
    },

    matchChartKeyToVideo() {
        const btn = document.getElementById('lib-yt-match-key');
        const diff = parseInt(btn?.dataset?.diff || '0', 10);
        if (!diff || !RepertorioApp.currentSong) return;
        RepertorioApp._semitoneShift = Math.max(-12, Math.min(12, (RepertorioApp._semitoneShift || 0) + diff));
        RepertorioApp._applyTransposeShift();
    },

    parseId(str) {
        const s = String(str || '').trim();
        if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
        const m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
        return m ? m[1] : null;
    },

    _getLinks() {
        try { return JSON.parse(localStorage.getItem('casio_yt_links') || '{}'); } catch { return {}; }
    },

    _saveLink(songId, videoId) {
        if (!songId || !videoId) return;
        const map = this._getLinks();
        map[songId] = videoId;
        try { localStorage.setItem('casio_yt_links', JSON.stringify(map)); } catch {}
    },

    onSongOpen(songId, meta) {
        this._currentSongId = songId;
        this._currentMeta = meta ? { ...meta } : null;
        this._renderTracks(meta);
        this.updateKeyStatus();
        const saved = this._getLinks()[songId] || this.parseId(meta?.youtube || meta?.youtubeId || '');
        const inp = document.getElementById('lib-yt-input');
        if (inp) inp.value = saved ? `https://youtu.be/${saved}` : '';
        if (saved) {
            const bar = document.getElementById('lib-yt-bar');
            if (bar) bar.style.display = 'flex';
            this.loadVideo(saved, false);
        } else if (this.player && typeof this.player.stopVideo === 'function') {
            this.player.stopVideo();
            this._stopSync();
        }
    },

    _ensureApi() {
        if (this._apiReady || this._apiLoaded) return;
        this._apiLoaded = true;
        window.onYouTubeIframeAPIReady = () => {
            this._apiReady = true;
            if (this._pendingId) {
                const { id, autoplay } = this._pendingId;
                this._pendingId = null;
                this.loadVideo(id, autoplay);
            }
        };
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
    },

    _renderTracks(meta) {
        const wrap = document.getElementById('lib-yt-tracks');
        if (!wrap) return;
        const tracks = Array.isArray(meta?.youtube_tracks) ? meta.youtube_tracks : [];
        if (!tracks.length) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
        wrap.style.display = 'flex';
        wrap.innerHTML = tracks.map((t, i) => `
            <button class="btn" data-yt-track="${i}" style="padding:4px 10px; font-size:12px; font-weight:700; ${i === 0 ? 'border-color:var(--accent); color:var(--accent);' : ''}">
                ${escHtml(t.label || ('Parte ' + (i + 1)))}
            </button>
        `).join('');
        wrap.querySelectorAll('button[data-yt-track]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.ytTrack, 10);
                const tr = tracks[idx];
                if (!tr) return;
                wrap.querySelectorAll('button[data-yt-track]').forEach(b => {
                    b.style.borderColor = '';
                    b.style.color = '';
                });
                btn.style.borderColor = 'var(--accent)';
                btn.style.color = 'var(--accent)';
                const vid = this.parseId(tr.youtube || '');
                if (!vid) return;
                if (this._currentMeta && tr.key) this._currentMeta.youtube_key = tr.key;
                this.updateKeyStatus();
                const inp = document.getElementById('lib-yt-input');
                if (inp) inp.value = `https://youtu.be/${vid}`;
                this.loadVideo(vid, true, tr.start, tr.end);
            });
        });
    },

    loadVideo(videoId, autoplay, startSec, endSec) {
        this._ensureApi();
        if (!this._apiReady || typeof YT === 'undefined' || !YT.Player) {
            this._pendingId = { id: videoId, autoplay, startSec, endSec };
            return;
        }
        const opts = { videoId };
        if (typeof startSec === 'number') opts.startSeconds = startSec;
        if (typeof endSec === 'number') opts.endSeconds = endSec;
        if (this.player && typeof this.player.loadVideoById === 'function') {
            if (autoplay) this.player.loadVideoById(opts);
            else this.player.cueVideoById(opts);
            return;
        }
        this.player = new YT.Player('lib-yt-player', {
            width: '220',
            height: '124',
            videoId,
            playerVars: { rel: 0, modestbranding: 1, start: startSec || undefined, end: endSec || undefined },
            events: {
                onReady: () => { if (autoplay) this.player.playVideo(); },
                onStateChange: (e) => this._onState(e.data)
            }
        });
    },

    hasVideo() {
        return !!(this._getLinks()[this._currentSongId] || this.parseId(this._currentMeta?.youtube || this._currentMeta?.youtubeId || ''));
    },

    togglePlay() {
        if (!this.player || typeof this.player.getPlayerState !== 'function') {
            const bar = document.getElementById('lib-yt-bar');
            if (bar) bar.style.display = 'flex';
            return;
        }
        const st = this.player.getPlayerState();
        if (st === YT.PlayerState.PLAYING) this.player.pauseVideo();
        else this.player.playVideo();
    },

    _onState(state) {
        const playing = typeof YT !== 'undefined' && state === YT.PlayerState.PLAYING;
        const btn = document.getElementById('lib-yt-play');
        const fsBtn = document.getElementById('_fs-yt');
        if (btn) btn.textContent = playing ? 'Pause' : 'Play';
        if (fsBtn) fsBtn.textContent = playing ? 'YT Pause' : 'YT Play';
        if (playing) this._startSync();
        else this._stopSync();
    },

    _fmt(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    },

    _startSync() {
        this._stopSync();
        this._reanchor();
        this._timer = setInterval(() => {
            if (!this.player || typeof this.player.getCurrentTime !== 'function') return;
            const cur = this.player.getCurrentTime() || 0;
            const dur = this.player.getDuration() || 0;
            const timeEl = document.getElementById('lib-yt-time');
            if (timeEl) timeEl.textContent = `${this._fmt(cur)} / ${this._fmt(dur)}`;
            const syncOn = document.getElementById('lib-yt-sync')?.checked;
            if (!syncOn || dur <= 0) return;

            const viewer = document.getElementById('lib-chords-view');
            if (!viewer) return;
            const isFs = viewer.classList.contains('fullscreen-song');
            const actual = isFs ? viewer.scrollTop : window.scrollY;

            // Si el usuario movió el scroll manualmente o saltó de sección, re-anclar desde ahí
            if (this._lastAutoScroll !== null && Math.abs(actual - this._lastAutoScroll) > 22) {
                this._anchorTime = cur;
                this._anchorScroll = actual;
                this._lastAutoScroll = actual;
                return;
            }

            const maxScroll = isFs
                ? Math.max(0, viewer.scrollHeight - viewer.clientHeight)
                : Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            if (maxScroll <= 0) return;

            const pxPerSec = (maxScroll / dur) * (this._scrollSpeed || 1.0);
            const target = Math.max(0, Math.min(maxScroll, this._anchorScroll + (cur - this._anchorTime) * pxPerSec));
            this._lastAutoScroll = target;
            if (isFs) viewer.scrollTop = target;
            else window.scrollTo({ top: target, behavior: 'auto' });
        }, 250);
    },

    _stopSync() {
        if (this._timer) { clearInterval(this._timer); this._timer = null; }
    }
};
window.YouTubeSync = YouTubeSync;
