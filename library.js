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
        this._injectFSNavButtons();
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
        document.getElementById('lib-btn-fullscreen').addEventListener('click', () => this.toggleFullscreen());
        document.getElementById('btnMixerToFullLib')?.addEventListener('click', () => {
            document.querySelector('.nav-tab[data-target="view-library"]')?.click();
            this.openFullscreen();
        });
        document.addEventListener('fullscreenchange', () => {
            const viewer = document.getElementById('lib-chords-view');
            if (viewer && !document.fullscreenElement) {
                viewer.classList.remove('fullscreen-song');
                viewer.style.height = '';
                viewer.style.padding = '';
            }
        });

        // ← → to navigate between songs in the active event
        document.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            this._navSong(e.key === 'ArrowRight' ? 1 : -1);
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

    _applyTransposeShift() {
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

        // Show "add to event" banner if an event is active
        let banner = document.getElementById('_evt-add-banner');
        if (typeof EventsMgr !== 'undefined' && EventsMgr.activeEventId) {
            const events = EventsMgr.getAll();
            const evt = events.find(e => e.id === EventsMgr.activeEventId);
            if (evt) {
                if (!banner) {
                    banner = document.createElement('div');
                    banner.id = '_evt-add-banner';
                    const viewer = document.getElementById('lib-chords-view');
                    viewer?.parentNode?.insertBefore(banner, viewer);
                }
                banner.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 14px;border-radius:8px;background:rgba(var(--accent-rgb,0,255,204),0.1);border:1px solid var(--accent);margin-bottom:10px;gap:10px;';
                const songId = this.currentSong?._id || '';
                banner.innerHTML = `<span style="font-size:12px;font-weight:600;color:var(--accent);">Active event: ${escHtml(evt.name)}</span>
                    <button style="font-size:12px;font-weight:700;padding:4px 12px;border-radius:6px;background:var(--accent);color:var(--on-accent);border:none;cursor:pointer;"
                            onclick="EventsMgr.addSong(RepertorioApp.currentSong?._id)">+ Add</button>`;
            }
        } else if (banner) {
            banner.style.display = 'none';
        }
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
        // Notación inglesa: C D E F G A B
        const EN_ROOT = '[CDEFGAB]';
        // Sufijo inglés: accidental, calificador, extensión base, paréntesis numérico (9), (9/13), (add2), (maj7), etc.
        const EN_PAREN = '(?:\\((?:add|aug|maj|sus|dim|no)?\\d*(?:[/,](?:add|aug|maj|sus|dim|no)?\\d*)*\\))?';
        const EN_QUAL  = `(?:#|b)?(?:m(?:aj7?)?|M(?:aj7?)?|dim|aug|\\+(?:\\(aug\\))?|sus[24]?|(?:\\((?:add|aug)\\d*\\))|add\\d?|[79]|11|13)?(?:\\d+)?(?:sus[24])?${EN_PAREN}(?:\\/\\d+)?`;
        const EN_BASS  = '(?:\\/[CDEFGAB](?:#|b)?(?:[A-G][#b]?)?)?';

        // Notación española/solfège: DO RE MI FA SOL LA SI (y mayúsculas mixtas como Sol, Sim, Fa#)
        const ES_ROOT = '(?:DO|RE|MI|FA|SOL|LA|SI|Do|Re|Mi|Fa|Sol|La|Si)';
        // Sufijo español: igual de completo, con paréntesis numérico adicional
        const ES_PAREN = '(?:\\((?:add|aug|maj|sus|dim|no)?\\d*(?:[/,](?:add|aug|maj|sus|dim|no)?\\d*)*\\))?';
        const ES_QUAL  = `(?:#|b)?(?:m(?:aj7?)?|M(?:aj7?)?|dim|aug|\\+(?:\\(aug\\))?|sus[24]?|(?:\\((?:add|aug)\\d*\\))|add\\d?|[79]|11|13)?(?:\\d+)?(?:sus[24])?${ES_PAREN}(?:\\/\\d+)?`;
        const ES_BASS  = '(?:\\/(?:DO|RE|MI|FA|SOL|LA|SI|Do|Re|Mi|Fa|Sol|La|Si)(?:[#b])?(?:[A-G][#b]?)?)?';

        // Español PRIMERO: DO/RE/MI etc deben ganar sobre D/E/... inglés
        const CHORD_STRIP_RE = new RegExp(
            `(?:${ES_ROOT}${ES_QUAL}${ES_BASS}|${EN_ROOT}${EN_QUAL}${EN_BASS})`, 'g'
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
            if (!trimmed) return false;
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
            const leftover = noLabel.replace(CHORD_STRIP_RE, '').replace(/[\s\-–—|./\\()\[\]*,]+/gi, '').replace(/\d+/g, '').trim();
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
            `(${ES_ROOT}${ES_QUAL}${ES_BASS}|${EN_ROOT}${EN_QUAL}${EN_BASS})`, 'g'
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
                parsedLine = safeLine.slice(0, n) + splitConcatChords(safeLine.slice(n)).replace(CHORD_RE, chord =>
                    `<span class='chord' style='color:var(--accent); font-weight:bold;'>${chord}</span>`
                );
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
            let enRoot = root.replace(/[#b]$/, ''), isSpanish = false;
            for (const [es, en] of Object.entries(ES_TO_EN)) {
                if (root.toUpperCase().startsWith(es.toUpperCase()) &&
                    (root.length === es.length || '#b'.includes(root[es.length]))) {
                    enRoot = en;
                    isSpanish = es.length > 1; // DO/RE/MI/FA/SOL/LA/SI son >1 char
                    break;
                }
            }
            let idx = this.notes.indexOf(enRoot + (root.includes('#') ? '#' : ''));
            if (idx === -1) idx = this.notes.indexOf(enRoot);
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
            const ES_ROOT_RE = /^(DO|RE|MI|FA|SOL|LA|SI|Do|Re|Mi|Fa|Sol|La|Si)(#|b)?/i;
            const EN_ROOT_RE = /^([CDEFGAB])(#|b)?/;
            const esM = chordText.match(ES_ROOT_RE);
            const enM = !esM && chordText.match(EN_ROOT_RE);
            const root = esM ? esM[0] : (enM ? enM[0] : '');
            if (!root) return openTag + chordText + closeTag;

            const slashIdx = chordText.indexOf('/', root.length);
            let transposedChord;
            if (slashIdx !== -1) {
                const qual = chordText.slice(root.length, slashIdx);
                const bassPart = chordText.slice(slashIdx + 1);
                const esB = bassPart.match(ES_ROOT_RE);
                const enB = !esB && bassPart.match(EN_ROOT_RE);
                const bRoot = esB ? esB[0] : (enB ? enB[0] : '');
                const newBass = bRoot ? transposeRoot(bRoot) + bassPart.slice(bRoot.length) : bassPart;
                transposedChord = transposeRoot(root) + qual + '/' + newBass;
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
        this._injectFSNavButtons();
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

        // En modo normal va en <body> (un contenedor con efecto "cristal" rompía el position:fixed);
        // en pantalla completa el elemento es el visor, así que debe ir dentro de él.
        (document.fullscreenElement === viewer ? viewer : document.body).appendChild(toc);
        if (!this._tocFsBound) {
            this._tocFsBound = true;
            document.addEventListener('fullscreenchange', () => {
                const v = document.getElementById('lib-chords-view');
                if (v && !document.fullscreenElement) v.classList.remove('fullscreen-song'); // salir con Esc
                if (v && v.querySelector('span')) {
                    this._renderSectionTOC(v);
                    // el layout de pantalla completa se asienta después del evento
                    setTimeout(() => this._tocPlace && this._tocPlace(), 150);
                }
            });
        }

        // Coloca el índice a la derecha del visor y a la altura visible; lo oculta si el visor sale de pantalla
        if (this._tocPlace) {
            window.removeEventListener('scroll', this._tocPlace, true);
            window.removeEventListener('resize', this._tocPlace);
        }
        const place = () => {
            if (!toc.isConnected) {
                window.removeEventListener('scroll', place, true);
                window.removeEventListener('resize', place);
                return;
            }
            const vh = window.innerHeight;
            const fs = document.fullscreenElement === viewer || viewer.classList.contains('fullscreen-song');
            if (fs) {
                // Pantalla completa: el visor ocupa toda la pantalla; pegar el índice arriba a la derecha
                toc.style.display = 'flex';
                toc.style.zIndex = '10001';
                toc.style.top = '12px';
                toc.style.maxHeight = Math.max(60, vh - 24) + 'px';
                toc.style.left = Math.max(8, window.innerWidth - toc.offsetWidth - 12) + 'px';
                return;
            }
            toc.style.zIndex = '50';
            const r = viewer.getBoundingClientRect();
            if (r.width === 0 || r.bottom < 60 || r.top > vh - 60) { toc.style.display = 'none'; return; }
            toc.style.display = 'flex';
            const top = Math.max(r.top + 6, 8);
            toc.style.top = top + 'px';
            toc.style.maxHeight = Math.max(60, vh - top - 8) + 'px';
            toc.style.left = Math.max(8, r.right - toc.offsetWidth - 8) + 'px';
        };
        this._tocPlace = place;
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        place();
    },

    _navSong(dir) {
        const evt = EventsMgr?.getAll?.()?.find?.(ev => ev.id === EventsMgr.activeEventId);
        if (!evt?.songs?.length) return;
        const songs = evt.songs.map(s => (typeof s === 'string' ? { id: s, versionFile: null } : s));
        const curId = RepertorioApp.currentSong?._id;
        const idx = songs.findIndex(s => s.id === curId);
        if (idx === -1) return;
        const target = songs[idx + dir];
        if (!target) return;
        RepertoireSync.openSong(target.id, target.versionFile || '');
    },

    _injectFSNavButtons() {
        const viewer = document.getElementById('lib-chords-view');
        if (!viewer || document.getElementById('_fs-prev')) return;

        const prev = document.createElement('button');
        prev.id = '_fs-prev';
        prev.className = 'fs-nav-btn fs-nav-prev';
        prev.textContent = '← Prev';
        prev.addEventListener('click', () => this._navSong(-1));

        const next = document.createElement('button');
        next.id = '_fs-next';
        next.className = 'fs-nav-btn fs-nav-next';
        next.textContent = 'Next →';
        next.addEventListener('click', () => this._navSong(+1));

        const mixer = document.createElement('button');
        mixer.id = '_fs-mixer';
        mixer.className = 'fs-nav-btn fs-nav-mixer';
        mixer.textContent = 'Mixer';
        mixer.title = 'Go to Mixer';
        mixer.addEventListener('click', () => {
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
            viewer.classList.remove('fullscreen-song');
            viewer.style.height = '';
            viewer.style.padding = '';
            document.querySelector('.nav-tab[data-target="view-mixer"]')?.click();
        });

        const exit = document.createElement('button');
        exit.id = '_fs-exit';
        exit.className = 'fs-nav-btn fs-nav-exit';
        exit.textContent = 'Exit';
        exit.title = 'Exit fullscreen';
        exit.addEventListener('click', () => {
            viewer.classList.remove('fullscreen-song');
            viewer.style.height = '';
            viewer.style.padding = '';
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        });

        const zoomOut = document.createElement('button');
        zoomOut.id = '_fs-zoom-out';
        zoomOut.className = 'fs-nav-btn fs-nav-zoom-out';
        zoomOut.textContent = 'A-';
        zoomOut.title = 'Zoom out';
        zoomOut.addEventListener('click', () => this._stepFsZoom(-2));

        const zoomIn = document.createElement('button');
        zoomIn.id = '_fs-zoom-in';
        zoomIn.className = 'fs-nav-btn fs-nav-zoom-in';
        zoomIn.textContent = 'A+';
        zoomIn.title = 'Zoom in';
        zoomIn.addEventListener('click', () => this._stepFsZoom(+2));

        const ytBtn = document.createElement('button');
        ytBtn.id = '_fs-yt';
        ytBtn.className = 'fs-nav-btn fs-nav-yt';
        ytBtn.textContent = 'YT Play';
        ytBtn.title = 'Play / Pause YouTube';
        ytBtn.addEventListener('click', () => YouTubeSync?.togglePlay());

        viewer.appendChild(prev);
        viewer.appendChild(mixer);
        viewer.appendChild(next);
        viewer.appendChild(exit);
        viewer.appendChild(zoomOut);
        viewer.appendChild(zoomIn);
        viewer.appendChild(ytBtn);

        // Transpose de la canción (el mismo de la barra de Library, no el del piano)
        const trn = (id, cls, text, title, onClick) => {
            const b = document.createElement('button');
            b.id = id;
            b.className = 'fs-nav-btn ' + cls;
            b.textContent = text;
            b.title = title;
            b.addEventListener('click', onClick);
            viewer.appendChild(b);
        };
        trn('_fs-trn-down', 'fs-nav-trn-down', '-', 'Song transpose -1', () => this._shiftTranspose(-1));
        trn('_fs-trn-val', 'fs-nav-trn-val', '', 'Song transpose (tap to reset)', () => this._resetTranspose());
        trn('_fs-trn-up', 'fs-nav-trn-up', '+', 'Song transpose +1', () => this._shiftTranspose(+1));
        this._updateTransposeLabels();
    },

    _updateTransposeLabels() {
        const st = this._semitoneShift || 0;
        const text = st > 0 ? `+${st}` : `${st}`;
        const lbl = document.getElementById('lib-transpose-label');
        if (lbl) lbl.textContent = text;
        const fsLbl = document.getElementById('_fs-trn-val');
        if (fsLbl) fsLbl.textContent = 'Song ' + text;
    },

    _fsFontSize: 14,
    _stepFsZoom(delta) {
        this._fsFontSize = Math.min(26, Math.max(9, (this._fsFontSize || 14) + delta));
        const viewer = document.getElementById('lib-chords-view');
        if (viewer && viewer.classList.contains('fullscreen-song')) {
            viewer.style.fontSize = this._fsFontSize + 'px';
        }
    },

    openFullscreen() {
        const viewer = document.getElementById('lib-chords-view');
        if (!viewer) return;
        this._injectFSNavButtons();
        if (!document.fullscreenElement) {
            viewer.requestFullscreen().catch(err => {
                console.warn('Fullscreen error:', err.message);
            });
        }
        viewer.classList.add('fullscreen-song');
        viewer.style.fontSize = (this._fsFontSize || 14) + 'px';
        viewer.style.height = '';
        viewer.style.padding = '';
        setTimeout(() => this._tocPlace && this._tocPlace(), 150);
    },

    toggleFullscreen() {
        const viewer = document.getElementById('lib-chords-view');
        if (!viewer) return;
        if (!document.fullscreenElement) {
            this.openFullscreen();
        } else {
            document.exitFullscreen().catch(() => {});
            viewer.classList.remove('fullscreen-song');
            viewer.style.height = '';
            viewer.style.padding = '';
        }
    }
};

// ================= CLOUD SYNC =================
function initCloudSync() {
    const btnSaveKeys = document.getElementById('btnSaveApiKeys');
    if(btnSaveKeys) {
        document.getElementById('api-key-github').value = ghPat() || '';

        btnSaveKeys.addEventListener('click', () => {
            setGhPat(document.getElementById('api-key-github').value.trim());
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
                    const token = this._searchToken = (this._searchToken || 0) + 1;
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
        this._clearAlphaIndex();

        if (!songs || songs.length === 0) {
            wrap.innerHTML = "<div style='color:var(--text-muted);font-size:12px;padding:10px;'>No songs in the library.</div>";
            wrap.style.paddingRight = '';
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
                    <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:var(--accent);opacity:0.7;padding:2px 0 5px;border-bottom:1px solid rgba(255,255,255,0.06);margin-bottom:6px;">Recientes</div>
                    ${recents.map(s => `
                        <div style="display:flex;align-items:center;gap:8px;padding:7px 12px;border-radius:7px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);cursor:pointer;margin-bottom:3px;"
                             onclick="RepertoireSync.openSong('${jsArg(s.id)}')"
                             onmouseover="this.style.background='rgba(255,255,255,0.08)'"
                             onmouseout="this.style.background='rgba(255,255,255,0.03)'">
                            <span style="font-size:12px;font-weight:600;color:var(--text);flex:1;">${escHtml(s.title)}</span>
                            <span style="font-size:12px;color:var(--text-muted);">${escHtml(s.artist)}</span>
                        </div>`).join('')}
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

        wrap.style.paddingRight = '28px';
        wrap.innerHTML = recentsHtml + sorted.map(artist => {
            const count = byArtist[artist].length;
            const initial = escHtml(artist[0].toUpperCase());
            const aid = 'art-' + artist.replace(/[^a-z0-9]/gi, '_');
            return `<div id="${aid}" style="margin-bottom:4px;">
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

        // Índice alfabético
        const used = new Set(sorted.map(a => a[0].toUpperCase()));
        this._renderAlphaIndex(used, letter => {
            const target = [...wrap.querySelectorAll('[id^="art-"]')]
                .find(el => el.querySelector('span:nth-child(2)')?.textContent.trim()[0]?.toUpperCase() >= letter);
            if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
        });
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
        this._clearAlphaIndex();
        wrap.style.paddingRight = '';

        const hasActive = typeof EventsMgr !== 'undefined' && EventsMgr.activeEventId;

        wrap.innerHTML = `
            <div style="display:flex;align-items:center;gap:8px;padding:0 0 10px;border-bottom:1px solid rgba(255,255,255,0.08);margin-bottom:8px;position:sticky;top:0;background:var(--panel-bg,#1a1a2e);z-index:2;">
                <button onclick="RepertoireSync._backToArtists()"
                        style="display:flex;align-items:center;gap:4px;background:none;border:none;cursor:pointer;padding:4px 6px;border-radius:6px;color:var(--accent);font-size:12px;font-weight:700;letter-spacing:0.04em;"
                        onmouseover="this.style.background='rgba(255,255,255,0.07)'" onmouseout="this.style.background='none'">
                    ‹ ARTISTS
                </button>
                <span style="font-size:13px;font-weight:800;color:var(--text);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(artist)}</span>
                <span style="font-size:12px;color:var(--text-muted);">${songs.length} songs</span>
            </div>
            ${songs.length === 0
                ? "<div style='color:var(--text-muted);font-size:12px;padding:10px;'>No songs.</div>"
                : songs.map(s => `
                    <div style="display:flex;align-items:center;gap:4px;margin-bottom:3px;">
                        <div style="flex:1;padding:8px 12px;border-radius:7px;background:rgba(255,255,255,0.03);
                                    border:1px solid rgba(255,255,255,0.06);cursor:pointer;transition:background .12s;"
                             onmouseover="this.style.background='rgba(255,255,255,0.08)'"
                             onmouseout="this.style.background='rgba(255,255,255,0.03)'"
                             onclick="RepertoireSync.openSong('${jsArg(s.id)}')">
                            <span style="font-weight:600;font-size:13px;color:var(--text);">${escHtml(s.title)}</span>
                        </div>
                        ${hasActive ? `<div style="cursor:pointer;padding:6px 9px;border-radius:7px;background:rgba(255,255,255,0.05);
                                           border:1px solid rgba(255,255,255,0.1);font-size:13px;line-height:1;color:var(--accent);"
                                      title="Add to event" onclick="EventsMgr.addSong('${jsArg(s.id)}')">+</div>` : ''}
                    </div>`).join('')}`;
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
        this._clearAlphaIndex();
        wrap.style.paddingRight = '';

        if (!songs.length) {
            wrap.innerHTML = "<div style='color:var(--text-muted);font-size:12px;padding:10px;'>No results.</div>";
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
            <div style="margin-bottom:12px;">
                <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;
                            color:var(--accent);opacity:0.7;padding:2px 0 5px;border-bottom:1px solid rgba(255,255,255,0.06);margin-bottom:4px;">
                    ${hl(artist)}
                </div>
                ${byArtist[artist].map(s => `
                    <div style="padding:7px 10px 7px 14px;border-radius:7px;background:rgba(255,255,255,0.03);
                                border:1px solid rgba(255,255,255,0.06);cursor:pointer;margin-bottom:3px;transition:background .12s;"
                         onmouseover="this.style.background='rgba(255,255,255,0.08)'"
                         onmouseout="this.style.background='rgba(255,255,255,0.03)'"
                         onclick="RepertoireSync.openSong('${jsArg(s.id)}')">
                        <span style="font-weight:600;font-size:13px;color:var(--text);">${hl(s.title)}</span>
                        ${lyricIds && lyricIds.has(s.id) ? '<span style="font-size:12px;opacity:0.6;margin-left:6px;">· in lyrics</span>' : ''}
                    </div>`).join('')}
            </div>`).join('');
    },

    _clearAlphaIndex() {
        document.getElementById('_alpha-index')?.remove();
    },

    _renderAlphaIndex(usedLetters, onClickFn) {
        const wrap = document.getElementById('cloud-song-list-container');
        if (!wrap) return;
        this._clearAlphaIndex();
        const idx = document.createElement('div');
        idx.id = '_alpha-index';
        idx.style.cssText = 'position:absolute;top:0;right:0;bottom:0;width:20px;display:flex;flex-direction:column;justify-content:center;align-items:center;z-index:5;';
        idx.innerHTML = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').map(l => {
            const has = usedLetters.has(l);
            return `<div style="font-size:11px;font-weight:700;line-height:1.55;text-align:center;width:100%;cursor:${has?'pointer':'default'};color:${has?'var(--accent)':'rgba(255,255,255,0.15)'};"
                        ${has ? `onclick="RepertoireSync._alphaJump('${l}')"` : ''}>${l}</div>`;
        }).join('');
        wrap.insertBefore(idx, wrap.firstChild);
        this._alphaJumpFn = onClickFn;
    },

    _alphaJumpFn: null,
    _alphaJump(letter) { if (this._alphaJumpFn) this._alphaJumpFn(letter); },
    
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
        try {
            const metaRes = await fetch(`library/${id}/meta.json?v=` + Date.now());
            let meta = { title: 'Song', artist: 'Artist', original_key: 'C', versions: [] };
            if (metaRes.ok) meta = { ...meta, ...await metaRes.json() };

            // Determine which file to load
            const file = versionFile || (meta.versions?.length ? meta.versions[0].file : 'chords.txt');
            const res  = await fetch(`library/${id}/${file}?v=` + Date.now());
            if (!res.ok) throw new Error('File not found: ' + file);
            const text = await res.text();

            RepertorioApp._pendingSongId  = id;
            RepertorioApp._songMeta       = meta;
            RepertorioApp._activeVersion  = file;
            RepertorioApp.setSong(meta.title, meta.artist, text, meta.original_key);

            // Aplicar tono del evento activo si existe
            const activeEvt = EventsMgr?.getAll?.()?.find?.(e => e.id === EventsMgr.activeEventId);
            const evtEntry = activeEvt?.songs?.find?.(s => (s.id || s) === id);
            if (evtEntry?.transpose) {
                RepertorioApp._semitoneShift = evtEntry.transpose;
                RepertorioApp._applyTransposeShift();
            }

            // Show version picker if multiple versions exist
            this._renderVersionPicker(id, meta, file);

            // Save to recents
            this._saveRecent(id);
            syncLibUrl({ song: id, ver: versionFile || null, trn: RepertorioApp._semitoneShift || null });
            YouTubeSync?.onSongOpen(id, meta);
        } catch(e) {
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
        picker.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;padding:6px 10px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);';
        picker.innerHTML = `<span style="font-size:12px;color:var(--text-muted);font-weight:700;margin-right:4px;">Version:</span>` +
            versions.map((v, i) => {
                const isActive = v.file === activeFile;
                const ratingStr = (v.lcd != null && v.lcd > 0) ? ` · ${v.lcd}★` : '';
                const linkHtml = v.source
                    ? ` <a href="${safeUrl(v.source)}" target="_blank" rel="noopener"
                           title="View on lacuerda.net"
                           style="display:inline-flex;align-items:center;color:var(--text-muted);opacity:0.5;text-decoration:none;"
                           onclick="event.stopPropagation()"><span class="material-symbols-outlined" style="font-size:14px;">open_in_new</span></a>`
                    : '';
                return `<span style="display:inline-flex;align-items:center;gap:2px;">
                    <button onclick="RepertoireSync.openSong('${jsArg(id)}','${jsArg(v.file)}')"
                        style="font-size:12px;font-weight:700;padding:7px 14px;border-radius:7px;border:1px solid ${isActive ? 'var(--accent)' : 'rgba(255,255,255,0.2)'};
                        background:${isActive ? 'var(--accent)' : 'rgba(255,255,255,0.05)'};color:${isActive ? 'var(--on-accent)' : 'var(--text)'};cursor:pointer;min-height:34px;">
                        ${v.name ? escHtml(v.name) : site(v.file) + ' v' + (i+1)}${escHtml(ratingStr)}
                    </button>${linkHtml}</span>`;
            }).join('');
    }
};
window.RepertoireSync = RepertoireSync;

// ================= EVENTS MANAGER =================
const EventsMgr = {
    activeEventId: null,
    _cloudSha: null,  // SHA del events.json en GitHub para upserts

    getAll() {
        try { return JSON.parse(localStorage.getItem('casio_events') || '[]'); } catch { return []; }
    },

    save(events) {
        localStorage.setItem('casio_events', JSON.stringify(events));
    },

    async _pushToCloud(events) {
        const pat = ghPat();
        if (!pat) return;
        const path = `https://api.github.com/repos/${RepertoireSync.repoPath}/contents/library/events.json`;
        const body = { message: 'chore(events): sync events', content: btoa(unescape(encodeURIComponent(JSON.stringify(events, null, 2)))) };
        if (this._cloudSha) body.sha = this._cloudSha;
        const res = await fetch(path, { method: 'PUT', headers: { 'Authorization': `token ${pat}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (res.ok) { const d = await res.json(); this._cloudSha = d.content?.sha; }
    },

    async loadFromCloud() {
        const pat = ghPat();
        // Siempre cargar el archivo público (funciona sin PAT desde GitHub Pages)
        try {
            const res = await fetch('library/events.json?v=' + Date.now());
            if (res.ok) {
                const cloud = await res.json();
                if (Array.isArray(cloud)) {
                    // Cloud es fuente de verdad; solo agregar locales que no existen en cloud
                    const local = this.getAll();
                    const merged = [...cloud];
                    local.forEach(le => { if (le.id && !merged.find(ce => ce.id === le.id)) merged.push(le); });
                    localStorage.setItem('casio_events', JSON.stringify(merged));
                    this.render();
                } else {
                    this.render();
                }
            }
        } catch(e) { /* usa localStorage */ }
        // Obtener SHA para futuros pushes
        if (pat) {
            fetch(`https://api.github.com/repos/${RepertoireSync.repoPath}/contents/library/events.json`, {
                headers: { 'Authorization': `token ${pat}` }
            }).then(r => r.ok ? r.json() : null).then(d => { if (d?.sha) this._cloudSha = d.sha; }).catch(()=>{});
        }
    },

    async init() {
        document.getElementById('lib-btn-add-event')?.addEventListener('click', () => this.promptCreate());
        document.getElementById('lib-date-picker')?.addEventListener('change', () => this.render());
        // Por defecto se muestran TODOS los eventos; la fecha es solo un filtro opcional
        document.getElementById('lib-btn-clear-date')?.addEventListener('click', () => {
            const dp = document.getElementById('lib-date-picker');
            if (dp) dp.value = '';
            this.render();
        });
        await this.loadFromCloud();
        this.render();
    },

    promptCreate() {
        // Sin fecha elegida, el evento nuevo se crea con la fecha de hoy
        const t = new Date();
        const today = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
        const date = document.getElementById('lib-date-picker')?.value || today;
        const name = prompt(`Event name (${date}):`);
        if (!name || !name.trim()) return;
        const events = this.getAll();
        events.push({ id: 'evt_' + Date.now(), name: name.trim(), date, songs: [] });
        this.save(events);
        this.render();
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
                return `<div style="display:flex;align-items:center;gap:6px;padding:5px 8px;border-radius:6px;background:rgba(255,255,255,0.04);margin-bottom:2px;min-width:0;">
                    <span style="color:var(--text-muted);font-size:12px;min-width:16px;text-align:right;flex-shrink:0;">${i+1}.</span>
                    <div style="flex:1;min-width:0;cursor:pointer;" onclick="RepertoireSync.openSong('${jsArg(sid)}','${jsArg(entry.versionFile||'')}')">
                        <div style="font-size:12px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(title)}${verLabel}</div>
                        <div style="font-size:12px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(artist)}</div>
                    </div>
                    <span style="cursor:pointer;padding:2px 6px;border-radius:4px;color:rgba(255,100,100,0.8);font-size:12px;font-weight:700;flex-shrink:0;"
                          onclick="EventsMgr.removeSong('${jsArg(evt.id)}','${jsArg(sid)}')" title="Remove">✕</span>
                </div>`;
            }).join('') : `<div style="padding:8px;text-align:center;font-size:12px;color:var(--text-muted);">No songs yet.</div>`) : '';

            return `<div style="border-radius:10px;border:1px solid ${isActive ? 'var(--accent)' : 'rgba(255,255,255,0.08)'};overflow:hidden;margin-bottom:6px;">
                <div style="display:flex;align-items:center;padding:10px 12px;cursor:pointer;background:rgba(255,255,255,0.04);gap:8px;"
                     onclick="EventsMgr.toggleActive('${jsArg(evt.id)}')">
                    <div style="flex:1;">
                        <div style="font-weight:700;font-size:13px;color:${isActive ? 'var(--accent)' : 'var(--text)'};">${escHtml(evt.name)}</div>
                        <div style="font-size:12px;color:var(--text-muted);">${escHtml(evt.date)} · ${evt.songs.length} ${evt.songs.length !== 1 ? 'songs' : 'song'}</div>
                    </div>
                    <span style="font-size:12px;color:var(--text-muted);">${isActive ? '▲' : '▼'}</span>
                    <span style="cursor:pointer;padding:3px 7px;border-radius:5px;background:rgba(255,60,60,0.12);color:rgba(255,100,100,0.8);font-size:12px;font-weight:700;"
                          onclick="event.stopPropagation();EventsMgr.deleteEvent('${jsArg(evt.id)}')" title="Delete event">✕</span>
                </div>
                ${isActive ? `<div style="padding:8px;">${songsHTML}
                    <div style="margin-top:6px;padding:6px;text-align:center;font-size:12px;color:var(--text-muted);border:1px dashed rgba(255,255,255,0.12);border-radius:6px;">
                        Open a song in SONGS and tap <b style="color:var(--accent);">+</b> to add it here
                    </div>
                </div>` : ''}
            </div>`;
        }).join('');
    },

    toggleActive(id) {
        this.activeEventId = this.activeEventId === id ? null : id;
        syncLibUrl({ event: this.activeEventId || null });
        this.render();
        RepertoireSync.renderSongList(RepertoireSync.allSongs);
        // Refresh banner in viewer
        if (RepertorioApp.currentSong) {
            const { title, artist, rawText, originalKey, _id } = RepertorioApp.currentSong;
            RepertorioApp._pendingSongId = _id;
            RepertorioApp.setSong(title, artist, rawText, originalKey);
        }
    },

    addSong(songId, versionFile) {
        if (!songId) return;
        if (!this.activeEventId) return alert('Select an event in the EVENTS tab first.');
        const events = this.getAll();
        const evt = events.find(e => e.id === this.activeEventId);
        if (!evt) return;
        if (!evt.songs) evt.songs = [];
        // songs now stored as objects: {id, versionFile, transpose}
        const alreadyIn = evt.songs.find(s => (s.id || s) === songId);
        if (alreadyIn) { alert('This song is already in the event.'); return; }
        const meta = RepertorioApp._songMeta;
        const file = versionFile || meta?.versions?.[0]?.file || null;
        evt.songs.push({ id: songId, versionFile: file, transpose: 0 });
        this.save(events);
        this.render();
        // Flash feedback
        const banner = document.getElementById('_evt-add-banner');
        if (banner) {
            const btn = banner.querySelector('button');
            if (btn) { const orig = btn.textContent; btn.textContent = '✓ Added'; setTimeout(() => btn.textContent = orig, 1200); }
        }
    },

    setSongTranspose(eventId, songId, semitones) {
        const events = this.getAll();
        const evt = events.find(e => e.id === eventId);
        if (!evt) return;
        const entry = evt.songs.find(s => (s.id || s) === songId);
        if (!entry) return;
        entry.transpose = semitones;
        this.save(events);
        this.render();
        // Si esta canción está actualmente abierta, aplicar transposición de inmediato
        if (RepertorioApp.currentSong?._id === songId) {
            RepertorioApp._semitoneShift = semitones;
            RepertorioApp._applyTransposeShift();
        }
    },

    removeSong(eventId, songId) {
        if (!confirm('Remove this song from the event?')) return;
        const events = this.getAll();
        const evt = events.find(e => e.id === eventId);
        if (!evt) return;
        evt.songs = (evt.songs || []).filter(s => (s.id || s) !== songId);
        this.save(events);
        this.render();
    },

    deleteEvent(id) {
        if (!confirm('Delete this event?')) return;
        const events = this.getAll().filter(e => e.id !== id);
        this.save(events);
        if (this.activeEventId === id) {
            this.activeEventId = null;
            RepertoireSync.renderSongList(RepertoireSync.allSongs);
        }
        this.render();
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
            alert("Please go to PRESETS and configure your GitHub PAT to save to the cloud.");
            document.querySelector('[data-target="view-settings"]')?.click();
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
            await runLocal(artist.trim(), displayName.trim(), artistId.trim());
        } else {
            await runRemote(artist.trim(), displayName.trim(), artistId.trim());
        }

        if (btn) btn.disabled = false;
    }

    async function runLocal(artist, displayName, artistId) {
        setStatus('Using local server…', '');
        try {
            const body = { artist };
            if (displayName) body.displayName = displayName;
            if (artistId) body.artistId = artistId;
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

    async function runRemote(artist, displayName, artistId) {
        const pat = ghPat();
        if (!pat) {
            setStatus('⚠ GitHub token missing. Save it in Settings.', 'li-err');
            return;
        }
        setStatus('Sending to GitHub Actions…', '');
        const inputs = { artist };
        if (displayName) inputs.display_name = displayName;
        if (artistId) inputs.artist_id = artistId;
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
                setStatus('✅ Started on GitHub — wait ~2 min and reload Library', 'li-ok');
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
