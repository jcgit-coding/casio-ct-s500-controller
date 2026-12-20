// Diccionario de acordes compartido: miniatura en Library y lista "All chords" en Harmony.
(() => {
    const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
    const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const SOLFA = { do: 'C', re: 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B' };

    // sufijo que se muestra → intervalos en semitonos desde la raíz
    const TYPES = {
        '': [0, 4, 7], 'm': [0, 3, 7], '5': [0, 7], 'dim': [0, 3, 6], 'aug': [0, 4, 8],
        'sus2': [0, 2, 7], 'sus4': [0, 5, 7], 'add9': [0, 4, 7, 14], 'madd9': [0, 3, 7, 14], 'add11': [0, 4, 7, 17],
        '6': [0, 4, 7, 9], 'm6': [0, 3, 7, 9], '6/9': [0, 4, 7, 9, 14],
        '7': [0, 4, 7, 10], 'maj7': [0, 4, 7, 11], 'm7': [0, 3, 7, 10], 'm(maj7)': [0, 3, 7, 11],
        '7sus4': [0, 5, 7, 10], '7sus2': [0, 2, 7, 10], 'dim7': [0, 3, 6, 9], 'm7b5': [0, 3, 6, 10],
        '7b5': [0, 4, 6, 10], '7#5': [0, 4, 8, 10], 'maj7#5': [0, 4, 8, 11], 'maj7#11': [0, 4, 7, 11, 18],
        '7b9': [0, 4, 7, 10, 13], '7#9': [0, 4, 7, 10, 15], '7#11': [0, 4, 7, 10, 18],
        '9': [0, 4, 7, 10, 14], 'maj9': [0, 4, 7, 11, 14], 'm9': [0, 3, 7, 10, 14], '9sus4': [0, 5, 7, 10, 14],
        '11': [0, 7, 10, 14, 17], 'm11': [0, 3, 7, 10, 14, 17],
        '13': [0, 4, 7, 10, 14, 21], 'maj13': [0, 4, 7, 11, 14, 21], 'm13': [0, 3, 7, 10, 14, 21]
    };

    const ALIASES = {
        'maj': '', 'mayor': '', 'min': 'm', 'mi': 'm', '-': 'm', '°': 'dim', 'o': 'dim', '+': 'aug', 'sus': 'sus4', '4': 'sus4',
        '2': 'add9', 'add2': 'add9', '9add': 'add9', 'add4': 'add11', 'madd2': 'madd9', '69': '6/9',
        'maj': '', 'M': '', 'M7': 'maj7', 'ma7': 'maj7', '7M': 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', 'M9': 'maj9', 'M13': 'maj13',
        'min7': 'm7', '-7': 'm7', 'min9': 'm9', 'mM7': 'm(maj7)', 'mmaj7': 'm(maj7)', 'ø': 'm7b5', 'ø7': 'm7b5',
        'm7-5': 'm7b5', '°7': 'dim7', 'o7': 'dim7', '7+': 'maj7', '7sus': '7sus4', 'sus47': '7sus4', '+7': '7#5', 'aug7': '7#5'
    };

    const NOTE_RE = /^(sol|do|re|mi|fa|la|si|[a-g])(#|b|♯|♭)?/i;

    function parseNote(text) {
        const m = text.match(NOTE_RE);
        if (!m) return null;
        const letter = SOLFA[m[1].toLowerCase()] || m[1].toUpperCase();
        const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0;
        return { pc: (LETTER[letter] + acc + 12) % 12, flat: acc < 0, letter, rest: text.slice(m[0].length) };
    }

    function lookup(suffix) {
        const clean = suffix.replace(/[()\s]/g, '');
        for (const s of [suffix, clean]) {
            if (s in TYPES) return s;
            if (s in ALIASES) return ALIASES[s];
        }
        // "Maj7", "MAJ9", "SUS4"… pero sin confundir M (mayor) con m (menor)
        const lower = clean.replace(/^(maj|min|sus|add|dim|aug)/i, x => x.toLowerCase());
        if (lower in TYPES) return lower;
        return lower in ALIASES ? ALIASES[lower] : null;
    }

    // Devuelve { name, notes:[{key, label, bass}], exact } o null si no es un acorde
    function parse(chord) {
        const text = String(chord || '').trim().replace(/[.,:;*]+$/, '');
        const root = parseNote(text);
        if (!root) return null;
        let suffix = root.rest;
        let bass = null;
        const slash = suffix.lastIndexOf('/');
        if (slash >= 0) {
            const b = parseNote(suffix.slice(slash + 1));
            if (b && !b.rest) { bass = b; suffix = suffix.slice(0, slash); }
        }
        let type = lookup(suffix);
        const exact = type !== null;
        if (!exact) type = /^(m(?!aj)|-)/.test(suffix) ? 'm' : '';

        const minorish = /^(m(?!aj)|dim|m7b5)/.test(type);
        const useFlats = root.flat || (bass && bass.flat) || (root.letter === 'F' && root.pc === 5) ||
            (minorish && [0, 2, 7].includes(root.pc));
        const names = useFlats ? FLATS : SHARPS;

        const notes = [];
        let base = root.pc;
        if (bass) {
            notes.push({ key: bass.pc, label: names[bass.pc], bass: true });
            if (base <= bass.pc) base += 12;
        }
        for (const iv of TYPES[type]) {
            let key = base + iv;
            while (key > 23) key -= 12;
            if (!notes.some(n => n.key === key)) notes.push({ key, label: names[key % 12], bass: false });
        }
        const name = names[root.pc] + type + (bass ? '/' + names[bass.pc] : '');
        return { name, notes, exact };
    }

    // Teclado de dos octavas; el bajo de un acorde con barra va en naranja
    function keyboardSVG(notes, maxWidth) {
        const whites = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23];
        const blackPos = { 1: 1, 3: 2, 6: 4, 8: 5, 10: 6, 13: 8, 15: 9, 18: 11, 20: 12, 22: 13 };
        const hit = new Map(notes.map(n => [n.key, n]));
        const color = (k, idle) => hit.has(k) ? (hit.get(k).bass ? '#f59e0b' : '#4a90e2') : idle;
        let svg = `<svg viewBox="0 0 336 100" width="100%" style="max-width:${maxWidth || 550}px;display:block;margin:0 auto;">`;
        whites.forEach((k, i) => {
            svg += `<rect x="${i * 24}" y="0" width="24" height="80" rx="2" fill="${color(k, 'white')}" stroke="#333" stroke-width="1.5"/>`;
        });
        Object.entries(blackPos).forEach(([k, w]) => {
            svg += `<rect x="${w * 24 - 8}" y="0" width="16" height="50" rx="1" fill="${color(+k, '#222')}" stroke="#111" stroke-width="1.5"/>`;
        });
        for (const n of notes) {
            const x = whites.includes(n.key) ? whites.indexOf(n.key) * 24 + 12 : blackPos[n.key] * 24;
            svg += `<text x="${x}" y="95" font-family="sans-serif" font-size="13" font-weight="bold" fill="${n.bass ? '#f59e0b' : '#e74c3c'}" text-anchor="middle">${n.label}</text>`;
        }
        return svg + '</svg>';
    }

    window.ChordDict = { TYPES, parse, keyboardSVG, SHARPS };

    // ── Miniatura al tocar un acorde en Library ──
    let pop = null, anchor = null;
    function close() { pop?.remove(); pop = anchor = null; }

    function open(span) {
        const chord = parse(span.textContent);
        if (!chord) return;
        close();
        anchor = span;
        pop = document.createElement('div');
        pop.id = 'chord-pop';
        pop.style.cssText = 'position:fixed;z-index:100000;width:min(300px,92vw);padding:8px 10px;border-radius:10px;' +
            'background:#15181d;color:#fff;border:1px solid var(--accent);box-shadow:0 8px 24px rgba(0,0,0,0.5);font-family:sans-serif;';
        // name y labels salen de tablas fijas, no del texto de la canción
        pop.innerHTML = `<div style="font-size:14px;font-weight:800;text-align:center;margin-bottom:6px;">${chord.name}` +
            (chord.exact ? '' : ' <span style="font-weight:400;font-size:11px;opacity:0.7;">(base triad only)</span>') +
            `</div>${keyboardSVG(chord.notes, 280)}`;
        // En pantalla completa solo se ve lo que está dentro del elemento en pantalla completa
        (document.fullscreenElement || document.body).appendChild(pop);
        const r = span.getBoundingClientRect(), p = pop.getBoundingClientRect();
        const left = Math.max(6, Math.min(r.left + r.width / 2 - p.width / 2, window.innerWidth - p.width - 6));
        const below = r.bottom + 8;
        const top = below + p.height > window.innerHeight ? Math.max(6, r.top - p.height - 8) : below;
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
        // Dentro del visor con efecto "cristal", position:fixed se mide desde el visor y no desde la pantalla:
        // se mide dónde cayó y se compensa la diferencia
        const q = pop.getBoundingClientRect();
        pop.style.left = (2 * left - q.left) + 'px';
        pop.style.top = (2 * top - q.top) + 'px';
    }

    // En captura: un toque sobre un acorde no debe disparar los gestos del visor
    document.addEventListener('click', e => {
        const span = e.target.closest?.('#lib-chords-view .chord');
        if (span) {
            e.stopPropagation();
            if (span === anchor) close(); else open(span);
        } else if (pop && !pop.contains(e.target)) {
            close();
        }
    }, true);
    // Solo gestos del usuario: el auto-scroll de la canción no debe cerrarla
    for (const ev of ['wheel', 'touchmove']) document.addEventListener(ev, close, { capture: true, passive: true });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    document.addEventListener('fullscreenchange', close);
})();
