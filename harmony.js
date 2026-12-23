document.addEventListener('DOMContentLoaded', () => {
    const harmKeySelect = document.getElementById('harm-key');
    const harmModeSelect = document.getElementById('harm-mode');
    const chordsContainer = document.getElementById('harm-chords-container');

    const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

    // Diatonic chord data per mode
        const EXT_INTERVALS = {
        'Maj7': [0, 4, 7, 11],
        'Maj9': [0, 4, 7, 11, 14],
        'add9': [0, 4, 7, 14],
        'sus2': [0, 2, 7],
        'sus4': [0, 5, 7],
        'm7':   [0, 3, 7, 10],
        'm9':   [0, 3, 7, 10, 14],
        'm11':  [0, 3, 7, 10, 14, 17],
        'm11(b9)': [0, 3, 7, 10, 13, 17],
        '6':    [0, 4, 7, 9],
        '6/9':  [0, 4, 7, 9, 14],
        'm6':   [0, 3, 7, 9],
        'madd9': [0, 3, 7, 14],
        'madd11': [0, 3, 7, 17],
        '7sus4': [0, 5, 7, 10],
        '9sus4': [0, 5, 7, 10, 14],
        'm11b5': [0, 3, 6, 10, 17],
        'm7b5(b13)': [0, 3, 6, 10, 20],
        '#11':  [0, 4, 7, 11, 18],
        'Maj13(#11)': [0, 4, 7, 11, 14, 18, 21],
        '7':    [0, 4, 7, 10],
        '9':    [0, 4, 7, 10, 14],
        '13':   [0, 4, 7, 10, 14, 21],
        'm7b5': [0, 3, 6, 10],
        'm7b5(b9)': [0, 3, 6, 10, 13]
    };


    function formatChordName(root, qual, ext) {
        if (!ext) {
            if (qual === 'm') return root + 'm';
            if (qual === 'dim') return root + 'dim';
            return root; 
        }
        if (ext === 'sus2' || ext === 'sus4') return root + ' ' + ext; 
        if (ext === '#11') return root + 'Maj7#11'; 
        if (ext.startsWith('m') || ext.startsWith('Maj') || /^\d/.test(ext)) return root + ext; 
        return root + ' ' + ext;
    }

    // Only notes of the scale: the same for every mode, which are these degrees in another order.
    const DEG_EXTS = [
        ['Maj7', 'Maj9', '6', '6/9', 'add9', 'sus2', 'sus4'],       // Ionian 1
        ['m7', 'm9', 'm11', 'm6', 'madd9', 'sus2', 'sus4'],         // Ionian 2
        ['m7', 'm11(b9)', 'madd11', 'sus4', '7sus4'],               // Ionian 3
        ['Maj7', 'Maj9', 'Maj13(#11)', '#11', '6', '6/9', 'sus2'],  // Ionian 4
        ['7', '9', '13', '7sus4', '9sus4', 'sus2', 'sus4'],         // Ionian 5
        ['m7', 'm9', 'm11', 'madd9', '7sus4', 'sus2', 'sus4'],      // Ionian 6
        ['m7b5', 'm7b5(b9)', 'm11b5', 'm7b5(b13)']                  // Ionian 7
    ];

    const MODES = {
        ionian: {
            intervals:   [0, 2, 4, 5, 7, 9, 11],
            qualities:   ['Maj', 'm', 'm', 'Maj', 'Dom', 'm', 'dim'],
            degrees:     ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'],
            extensions:  [DEG_EXTS[0], DEG_EXTS[1], DEG_EXTS[2], DEG_EXTS[3], DEG_EXTS[4], DEG_EXTS[5], DEG_EXTS[6]],
            desc: "<strong>Emotional Portrait:</strong> Happy, bright, stable, and deeply restful. It is the color of 'home', the center of gravity that transmits safety and wholeness. Since it contains no external alterations, it sounds natural and direct, serving as the foundation for diatonic harmony.<br><br><strong>Avoid Notes:</strong> The perfect 11th is the ultimate Avoid Note. Omit the 11th or suspend the chord to a sus4.<br><br><strong>Study Progression:</strong> Imaj9 → vim9 → iim9 → V9 → Imaj9 (Classic Ballad)"
        },
        dorian: {
            intervals:   [0, 2, 3, 5, 7, 9, 10],
            qualities:   ['m', 'm', 'Maj', 'Dom', 'm', 'dim', 'Maj'],
            degrees:     ['i', 'ii', 'bIII', 'IV', 'v', 'vi°', 'bVII'],
            extensions:  [DEG_EXTS[1], DEG_EXTS[2], DEG_EXTS[3], DEG_EXTS[4], DEG_EXTS[5], DEG_EXTS[6], DEG_EXTS[0]],
            desc: "<strong>Emotional Portrait:</strong> Sophisticated, mysterious, and nostalgic with a glimmer of hope. It is the flagship sound of Neo-Soul, Modal Jazz, and Funk. The brightness of the natural major 6th prevents the minor chord from being completely sad, giving it a sophisticated, modern, and ethereal color.<br><br><strong>Avoid Notes:</strong> No strict avoid notes. The mode is highly symmetrical.<br><br><strong>Study Progression:</strong> im9 → IV9 → bVIImaj9 → im9 (Neo-Soul / Jazz Modal Groove)"
        },
        phrygian: {
            intervals:   [0, 1, 3, 5, 7, 8, 10],
            qualities:   ['m', 'Maj', 'Dom', 'm', 'dim', 'Maj', 'm'],
            degrees:     ['i', 'bII', 'bIII', 'iv', 'v°', 'bVI', 'bvii'],
            extensions:  [DEG_EXTS[2], DEG_EXTS[3], DEG_EXTS[4], DEG_EXTS[5], DEG_EXTS[6], DEG_EXTS[0], DEG_EXTS[1]],
            desc: "<strong>Emotional Portrait:</strong> Dark, tense, exotic, and intensely passionate. It is the classic sound of flamenco, metal, and mystery soundtracks. The use of the b2 / b9 generates an acoustic friction of immense dramatic weight that demands immediate resolution.<br><br><strong>Avoid Notes:</strong> The b2 is a highly dissonant note.<br><br><strong>Study Progression:</strong> im11(b9) → bIImaj13(#11) → bviim9 → im11(b9) (Epic Flamenco Cadence)"
        },
        lydian: {
            intervals:   [0, 2, 4, 6, 7, 9, 11],
            qualities:   ['Maj', 'Dom', 'm', 'dim', 'Maj', 'm', 'm'],
            degrees:     ['I', 'II', 'iii', '#iv°', 'V', 'vi', 'vii'],
            extensions:  [DEG_EXTS[3], DEG_EXTS[4], DEG_EXTS[5], DEG_EXTS[6], DEG_EXTS[0], DEG_EXTS[1], DEG_EXTS[2]],
            desc: "<strong>Emotional Portrait:</strong> Magical, dreamy, cinematic, and floating. It is the favorite color of film composers to convey wonder, flight, or space magic. The presence of the #11 opens the chord and makes it sound expansive and weightless.<br><br><strong>Avoid Notes:</strong> No avoid notes. The #11 is an extremely stable tension note.<br><br><strong>Study Progression:</strong> Imaj13(#11) → II9 → viim7 → Imaj13(#11) (Space Cinematic Progression)"
        },
        mixolydian: {
            intervals:   [0, 2, 4, 5, 7, 9, 10],
            qualities:   ['Dom', 'm', 'dim', 'Maj', 'm', 'm', 'Maj'],
            degrees:     ['I', 'ii', 'iii°', 'IV', 'v', 'vi', 'bVII'],
            extensions:  [DEG_EXTS[4], DEG_EXTS[5], DEG_EXTS[6], DEG_EXTS[0], DEG_EXTS[1], DEG_EXTS[2], DEG_EXTS[3]],
            desc: "<strong>Emotional Portrait:</strong> Earthy, bluesy, groovy, the engine of gospel and blues. It is the festive and restless color of Southern Rock and West Coast Funk. The minor 7th (b7) removes the classic rigidity of the major chord, giving it a constant rhythmic push.<br><br><strong>Avoid Notes:</strong> The perfect 11th clashes with the major 3rd by a semitone.<br><br><strong>Study Progression:</strong> I9 → bVIImaj13(#11) → iim9 → I9 (Gospel / Southern Rock Groove)"
        },
        aeolian: {
            intervals:   [0, 2, 3, 5, 7, 8, 10],
            qualities:   ['m', 'dim', 'Maj', 'm', 'm', 'Maj', 'Dom'],
            degrees:     ['i', 'ii°', 'bIII', 'iv', 'v', 'bVI', 'bVII'],
            extensions:  [DEG_EXTS[5], DEG_EXTS[6], DEG_EXTS[0], DEG_EXTS[1], DEG_EXTS[2], DEG_EXTS[3], DEG_EXTS[4]],
            desc: "<strong>Emotional Portrait:</strong> Melancholic, introspective, sad, and poetic without being tragic. It is the predominant sonority of classic rock, pop ballads, and folk music. It conveys a feeling of resignation or mature nostalgia, ideal for developing emotional ballads.<br><br><strong>Avoid Notes:</strong> The b13 is the Avoid Note.<br><br><strong>Study Progression:</strong> im9 → bVImaj13(#11) → ivm9 → bVII9 → im9 (Emotional Ballad Progression)"
        },
        locrian: {
            intervals:   [0, 1, 3, 5, 6, 8, 10],
            qualities:   ['dim', 'Maj', 'm', 'm', 'Maj', 'Dom', 'm'],
            degrees:     ['i°', 'bII', 'biii', 'iv', 'bV', 'bVI', 'bvii'],
            extensions:  [DEG_EXTS[6], DEG_EXTS[0], DEG_EXTS[1], DEG_EXTS[2], DEG_EXTS[3], DEG_EXTS[4], DEG_EXTS[5]],
            desc: "<strong>Emotional Portrait:</strong> Unstable, tense, dark, unsettling, and passing. Containing a diminished 5th over its tonic chord, it completely lacks harmonic stability. It feels like floating in quicksand, making it ideal for suspenseful film tension passages.<br><br><strong>Avoid Notes:</strong> The b2 and b5 are critical notes.<br><br><strong>Study Progression:</strong> im7b5(b9) → bIImaj9 → ivm11(b9) → im7b5(b9) (Tension / Suspense Passage)"
        }
    };

    const TRIAD = { Maj: [0, 4, 7], Dom: [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6] };
    const mod = (n, m) => ((n % m) + m) % m;

    // Names of the 12 notes in this scale: one letter per degree (F major has Bb, not A#); the rest follow its sharps or flats.
    function spelling(tonic, intervals) {
        const LETTERS = 'CDEFGAB', BASE = [0, 2, 4, 5, 7, 9, 11];
        let best = null;
        for (let l = 0; l < 7; l++) {
            const names = {};
            let cost = 0, sum = 0;
            intervals.forEach((iv, i) => {
                const pc = (tonic + iv) % 12, at = (l + i) % 7, acc = mod(pc - BASE[at] + 6, 12) - 6;
                names[pc] = LETTERS[at] + (acc > 0 ? '#'.repeat(acc) : 'b'.repeat(-acc));
                cost += Math.abs(acc) > 1 ? 100 : Math.abs(acc);
                sum += acc;
            });
            if (!best || cost < best.cost || (cost === best.cost && sum < best.sum)) best = { names, cost, sum };
        }
        const flats = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
        return NOTES.map((n, pc) => best.names[pc] || (best.sum < 0 ? flats[pc] : n));
    }

    // One octave up, both hands. From a white key: right 3-5 (123 12345) and left 5-3 (54321 321), or 4-4 when that would
    // put the thumb on a black key. From a black key: the thumbs of the major scale with the same notes.
    const BLACK = [1, 3, 6, 8, 10];
    const RIGHT_THUMBS = { 0: [0, 5], 7: [7, 0], 2: [2, 7], 9: [9, 2], 4: [4, 9], 11: [11, 4], 6: [11, 5], 1: [5, 0], 8: [0, 5], 3: [5, 0], 10: [0, 5], 5: [5, 0] };
    const LEFT_THUMBS = { 0: [7, 0], 7: [2, 7], 2: [9, 2], 9: [4, 9], 4: [11, 4], 11: [4, 11], 6: [11, 5], 1: [5, 0], 8: [0, 7], 3: [7, 2], 10: [2, 9], 5: [0, 5] };
    function fingering(tonic, intervals) {
        const pcs = [...intervals, 12].map(iv => (tonic + iv) % 12), white = i => !BLACK.includes(pcs[i]);
        if (white(0)) {
            const r = white(3), l = white(4);
            return {
                right: { fingers: r ? [1, 2, 3, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 1, 2, 3, 4], group: r ? '3-5' : '4-4' },
                left: { fingers: l ? [5, 4, 3, 2, 1, 3, 2, 1] : [4, 3, 2, 1, 4, 3, 2, 1], group: l ? '5-3' : '4-4' }
            };
        }
        const same = (x, y) => x.every(n => y.includes(n));
        const major = [...Array(12).keys()].find(k => same(MODES.ionian.intervals.map(iv => (k + iv) % 12), pcs));
        const rt = RIGHT_THUMBS[major];
        const lt = tonic === 6 && major === 9 ? [11, 4] : LEFT_THUMBS[major]; // F# minor keeps its usual left hand
        const count = (i, thumbs, step) => { let n = 1; while (!thumbs.includes(pcs[mod(i, 7)])) { i += step; n++; } return n; };
        return {
            right: { fingers: pcs.map((_, i) => count(i, rt, -1)), group: '' },
            left: { fingers: pcs.map((_, i) => count(i, lt, 1)), group: '' }
        };
    }

    function scaleSVG(tonic, intervals, names, hands) {
        const W = 40, isBlack = k => BLACK.includes(mod(k, 12)), keys = [];
        for (let k = isBlack(tonic) ? tonic - 1 : tonic; k <= tonic + 12 + (isBlack(tonic) ? 1 : 0); k++) keys.push(k);
        const whites = keys.filter(k => !isBlack(k));
        const x = k => isBlack(k) ? (whites.indexOf(k - 1) + 1) * W : whites.indexOf(k) * W + W / 2;
        const notes = [...intervals, 12].map(iv => tonic + iv), left = 34;
        const key = (k, w, h, idle) => `<rect x="${left + x(k) - w / 2}" y="34" width="${w}" height="${h}" rx="2" fill="${notes.includes(k) ? '#4a90e2' : idle}" stroke="#222" stroke-width="1.5"/>`;
        const row = (label, fingers, y) => `<text x="2" y="${y + 5}" font-size="14" font-weight="800" fill="var(--text-muted)">${label}</text>` + notes.map((k, i) => {
            const thumb = fingers[i] === 1;
            return `<circle cx="${left + x(k)}" cy="${y}" r="11" fill="${thumb ? 'var(--accent)' : 'none'}"/><text x="${left + x(k)}" y="${y + 6}" font-size="17" font-weight="800" text-anchor="middle" fill="${thumb ? 'var(--on-accent)' : 'var(--text)'}">${fingers[i]}</text>`;
        }).join('');
        return `<svg viewBox="0 0 ${left + whites.length * W + 2} 172" width="100%" style="max-width:550px;display:block;margin:0 auto;" font-family="sans-serif" role="img" aria-label="Right hand ${hands.right.fingers.join(' ')}, left hand ${hands.left.fingers.join(' ')}">`
            + whites.map(k => key(k, W, 100, 'white')).join('') + keys.filter(isBlack).map(k => key(k, 26, 58, '#222')).join('')
            + notes.map(k => `<text x="${left + x(k)}" y="${isBlack(k) ? 84 : 126}" font-size="13" font-weight="700" fill="#fff" text-anchor="middle">${names[mod(k, 12)]}</text>`).join('')
            + row('RH', hands.right.fingers, 16) + row('LH', hands.left.fingers, 154) + '</svg>';
    }

    const allSection = document.createElement('div');
    allSection.id = 'harm-all-chords';
    allSection.style.cssText = 'margin-bottom:20px;padding:12px;background:var(--panel-bg);border:1px solid var(--border);border-radius:8px;';
    document.getElementById('harm-bottom-section').before(allSection);

    let scale = null; // { tonic, mode, names, pcs } of the selected key and mode

    function showChord(title, root, intervals) {
        const notes = intervals.map(iv => { let key = root + iv; while (key > 23) key -= 12; return { key, label: scale.names[key % 12] }; });
        document.getElementById('harm-keyboard-title').innerHTML = `<span style="color:var(--text);">${title}</span> <span style="font-weight:400; opacity:0.7;">(${notes.map(n => n.label).join('-')})</span>`;
        document.getElementById('harm-keyboard-svg').innerHTML = window.ChordDict.keyboardSVG(notes);
    }

    // One chord is marked at a time, in the cards or in the full list.
    function press(btn) {
        document.querySelectorAll('#view-harmony .harm-btn[aria-pressed=true]').forEach(b => b.setAttribute('aria-pressed', 'false'));
        btn.setAttribute('aria-pressed', 'true');
    }

    function chordButton(text, onClick) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'harm-btn';
        btn.textContent = text;
        btn.setAttribute('aria-pressed', 'false');
        btn.addEventListener('click', () => { onClick(); press(btn); });
        return btn;
    }

    // Marks the degree and lists every chord on its root, not only on the key.
    function selectDegree(idx) {
        const root = (scale.tonic + scale.mode.intervals[idx]) % 12, name = scale.names[root];
        [...chordsContainer.children].forEach((c, i) => c.classList.toggle('on', i === idx));
        if (allSection.dataset.root === scale.names.join() + idx) return;
        allSection.dataset.root = scale.names.join() + idx;
        allSection.innerHTML = `<div style="font-size:14px;color:var(--text-muted);margin-bottom:8px;">All chords on <b style="color:var(--text);">${name}</b> (degree ${scale.mode.degrees[idx]}). Highlighted: only notes of the scale.</div>`;
        const wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
        const types = window.ChordDict.TYPES;
        Object.keys(types).sort((a, b) => /^\d+$/.test(a) - /^\d+$/.test(b)).forEach(type => {
            const btn = chordButton(name + type, () => {
                showChord(name + type, root, types[type]);
                document.getElementById('harm-keyboard-svg').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
            btn.classList.toggle('in-scale', types[type].every(iv => scale.pcs.includes((root + iv) % 12)));
            wrap.appendChild(btn);
        });
        allSection.appendChild(wrap);
    }

    function render() {
        const mode = MODES[harmModeSelect.value], tonic = NOTES.indexOf(harmKeySelect.value);
        scale = { tonic, mode, names: spelling(tonic, mode.intervals), pcs: mode.intervals.map(iv => (tonic + iv) % 12) };

        const info = document.getElementById('harm-mode-info');
        info.innerHTML = mode.desc;
        info.style.display = 'block';

        chordsContainer.innerHTML = '';
        mode.intervals.forEach((interval, idx) => {
            const root = (tonic + interval) % 12, name = scale.names[root], qual = mode.qualities[idx], triad = TRIAD[qual];
            const chordName = formatChordName(name, qual, '');
            const card = document.createElement('div');
            card.className = 'harm-card';
            const head = document.createElement('button');
            head.type = 'button';
            head.className = 'harm-head';
            head.innerHTML = `<span class="harm-deg">${mode.degrees[idx]}</span><span class="harm-name">${chordName}</span><span class="harm-notes">${triad.map(iv => scale.names[(root + iv) % 12]).join('-')}</span>`;
            const tags = document.createElement('div');
            tags.className = 'harm-tags';
            const base = chordButton('Triad', () => { selectDegree(idx); showChord(chordName, root, triad); });
            head.addEventListener('click', () => base.click());
            tags.append(base, ...mode.extensions[idx].map(ext => chordButton(ext, () => { selectDegree(idx); showChord(formatChordName(name, qual, ext), root, EXT_INTERVALS[ext]); })));
            card.append(head, tags);
            chordsContainer.appendChild(card);
        });
        chordsContainer.querySelector('.harm-btn').click();

        const hands = fingering(tonic, mode.intervals);
        const line = (hand, h) => {
            const thumbs = [...new Set(h.fingers.map((f, i) => f === 1 ? scale.names[(tonic + [...mode.intervals, 12][i]) % 12] : '').filter(Boolean))];
            return `<div><b>${hand}${h.group ? ' ' + h.group : ''}</b> · thumb on ${thumbs.join(' and ')}</div>`;
        };
        document.getElementById('harm-scale').innerHTML = `<div class="harm-scale-title">${scale.names[tonic]} ${harmModeSelect.selectedOptions[0].text} scale: fingers going up</div>`
            + scaleSVG(tonic, mode.intervals, scale.names, hands)
            + `<div class="harm-hands">${line('Right hand', hands.right)}${line('Left hand', hands.left)}<div>Going down: the same fingers in reverse.</div></div>`;
    }

    window.HarmonyScale = { spelling, fingering, MODES, EXT_INTERVALS };
    harmKeySelect.addEventListener('change', render);
    harmModeSelect.addEventListener('change', render);
    render();
});
