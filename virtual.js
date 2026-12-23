// ======================================================================
//  VIRTUAL VIEW (v370): 61-key keyboard with layers, split, touch velocity and chord display.
//  Tones and volumes are the Mixer's (one single state). The key you press is sent as it is: the
//  Casio applies OCTAVE/TRANSPOSE itself (RPN) and Virtual's own sound gets the same shift here.
//  Sustain here never sends CC64: note-offs are held back, so the player's pedal is not touched.
// ======================================================================
const Virtual = (() => {
    const PARTS = ['U1', 'U2', 'L'];
    const $ = id => document.getElementById(id);
    const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const isBlack = m => [1, 3, 6, 8, 10].includes(m % 12);
    const name = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);
    const LOW = 36, HIGH = 96; // C2..C7, like the CT-S500
    const WHITES = []; for (let m = LOW; m <= HIGH; m++) if (!isBlack(m)) WHITES.push(m);
    const W = 100 / WHITES.length;
    const left = m => WHITES.filter(x => x < m).length * W;
    const OUTS = [['pc', 'Virtual'], ['casio', 'Casio'], ['both', 'Both']];
    const KNOBS = [[74, 'Cutoff'], [73, 'Attack'], [91, 'Reverb'], [93, 'Chorus']];
    const SCENES = {
        'Piano':       { U1: 1,   U2: 8,   L: 212, on: ['U1'] },
        'Piano + pad': { U1: 1,   U2: 490, L: 271, on: ['U1', 'U2', 'L'] },
        'Organ':       { U1: 92,  U2: 517, L: 215, on: ['U1', 'U2', 'L'] },
        'Strings':     { U1: 271, U2: 517, L: 266, on: ['U1', 'U2', 'L'] },
    };
    // The extra layer: one sound of its own for the Casio keys, apart from U1, U2 and L. [program, volume, octaves up]
    const EXTRA_CH = [3, 4, 5];
    const BLENDS = {
        'Worship pad':  [[89, 100, 0], [49, 72, 0], [52, 50, 0]],
        'Soft strings': [[49, 100, 0], [48, 64, 0]],
        'Choir pad':    [[52, 92, 0], [89, 72, 0]],
        'Shimmer pad':  [[89, 100, 0], [49, 52, 1]],
    };
    const PC_KEYS = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];

    const st = { out: 'pc', on: { U1: true, U2: false, L: false }, split: 60, labels: true, vel: 'touch', prog: { U1: -1, U2: -1, L: -1 }, extra: '', gain: 100 };
    try {
        const s = JSON.parse(localStorage.getItem('casioVirtual')) || {};
        if (OUTS.some(o => o[0] === s.out)) st.out = s.out;
        if (WHITES.includes(s.split) && s.split > LOW) st.split = s.split;
        if (s.vel === 'touch' || Number(s.vel) > 0) st.vel = s.vel;
        if (BLENDS[s.extra] || /^\d+$/.test(s.extra) && s.extra < 128) st.extra = s.extra;
        if (s.gain >= 0 && s.gain <= 100) st.gain = Number(s.gain);
        if (typeof s.labels === 'boolean') st.labels = s.labels;
        PARTS.forEach(p => {
            if (typeof s.on?.[p] === 'boolean') st.on[p] = s.on[p];
            if (Number.isInteger(s.prog?.[p]) && s.prog[p] < 128) st.prog[p] = s.prog[p];
        });
    } catch (e) {}
    const save = () => { try { localStorage.setItem('casioVirtual', JSON.stringify(st)); } catch (e) {} };

    let ready = false, sustain = false, pcBase = 60, sceneTimers = [];
    const pointers = new Map(); // pointerId -> note under that finger (null = off the keys)
    const pressed = new Map();  // note -> Set of sources (fingers, computer keys)
    const sounding = new Map(); // note -> targets started at note-on, released on exactly those
    const casio = new Map();    // note -> Set of channels held on the real keyboard (display only)
    const typed = new Map();    // KeyboardEvent.code -> note

    // ---------------- sound ----------------
    // Lower off: the upper layers use the whole keyboard. Uppers off: Lower does.
    function layersFor(m) {
        const upper = ['U1', 'U2'].filter(p => st.on[p]);
        if (!st.on.L) return upper;
        return !upper.length || m < st.split ? ['L'] : upper;
    }
    function start(m, vel) {
        stop(m); // re-strike of a note the sustain was holding
        const pcNote = Math.max(0, Math.min(127, m + globalTranspose + globalOctave * 12));
        const targets = [];
        layersFor(m).forEach(p => {
            const ch = CHANNEL[p];
            if (st.out !== 'pc' && midiOutput) { midiOutput.send([0x90 | ch, m, vel]); targets.push({ ch, note: m }); }
            if (st.out !== 'casio' && window.pcSynth) { window.pcSynth.noteOn(ch, pcNote, vel); targets.push({ ch, note: pcNote, pc: true }); }
        });
        sounding.set(m, targets);
    }
    function stop(m) {
        (sounding.get(m) || []).forEach(t => {
            try { if (t.pc) window.pcSynth?.noteOff(t.ch, t.note); else midiOutput?.send([0x80 | t.ch, t.note, 0]); } catch (e) {}
        });
        sounding.delete(m);
    }
    function press(m, src, vel) {
        if (!pressed.has(m)) pressed.set(m, new Set());
        const first = !pressed.get(m).size;
        pressed.get(m).add(src);
        if (first) { start(m, vel); paintKeys(); }
    }
    function release(m, src) {
        const s = pressed.get(m);
        if (!s || !s.delete(src) || s.size) return;
        pressed.delete(m);
        if (!sustain) stop(m);
        paintKeys();
    }
    function releaseAll() {
        pointers.clear(); pressed.clear(); typed.clear(); casio.clear();
        [...sounding.keys()].forEach(stop);
        if (ready) paintKeys();
    }
    function setSustain(on) {
        sustain = on;
        if (!on) [...sounding.keys()].forEach(m => { if (!pressed.has(m)) stop(m); });
        $('vkSustain').classList.toggle('on', on); $('vkSustain').setAttribute('aria-pressed', on);
        paintKeys();
    }
    // Notes played on the real keyboard: shown on the keys and in the chord name.
    function external(ch, m, on) {
        if (on) { if (!casio.has(m)) casio.set(m, new Set()); casio.get(m).add(ch); }
        else if (casio.get(m)?.delete(ch) && !casio.get(m).size) casio.delete(m);
        if (ready && $('view-synth').classList.contains('active')) paintKeys();
    }

    // Casio keys on the extra layer. U1 and U2 send the same key twice: it sounds once, until the last one lets go.
    const extraNotes = new Map(); // key -> { from: Set of channels, on: [[channel, note]] }
    const extraParts = () => BLENDS[st.extra] || (st.extra === '' ? [] : [[Number(st.extra), 100, 0]]);
    function syncExtra() {
        const s = window.pcSynth; if (!s) return;
        extraParts().forEach(([prog, vol], i) => {
            const ch = EXTRA_CH[i];
            s.programChange(ch, prog); s.applyCC(7, vol, ch); s.applyCC(91, 50, ch);
        });
    }
    function casioNote(ch, key, vel) {
        const s = window.pcSynth, held = extraNotes.get(key);
        if (vel > 0) {
            if (held) return held.from.add(ch);
            const on = extraParts().map(([, , up], i) => [EXTRA_CH[i], Math.max(0, Math.min(127, key + globalTranspose + (globalOctave + up) * 12))]);
            extraNotes.set(key, { from: new Set([ch]), on });
            on.forEach(([c, n]) => s?.noteOn(c, n, vel));
        } else if (held?.from.delete(ch) && !held.from.size) {
            extraNotes.delete(key);
            held.on.forEach(([c, n]) => s?.noteOff(c, n));
        }
    }
    const casioPedal = v => EXTRA_CH.forEach(c => window.pcSynth?.applyCC(64, v, c));
    function casioStop() {
        extraNotes.forEach(h => h.on.forEach(([c, n]) => window.pcSynth?.noteOff(c, n)));
        extraNotes.clear(); casioPedal(0);
    }
    function applyGain() { window.pcSynth?.setVolume(st.gain / 100); }
    // What the browser says its own output takes; the cable and the Casio add almost nothing.
    function showDelay() {
        const c = window.pcSynth?._ctx, ms = c ? Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000) : 0;
        $('vkDelay').textContent = !ms ? 'Play a note to see the delay of this device.' : `Delay of this device: about ${ms} ms. ` + (ms <= 20 ? 'Good for any sound.' : 'Best for pads and strings; keep the piano on the Casio.');
    }

    // Virtual's sound: follows the Mixer tone (the Casio's program numbers follow General MIDI) unless chosen by hand.
    const program = p => st.prog[p] >= 0 ? st.prog[p] : (currentTone[p]?.program ?? 0);
    function syncPrograms() {
        const s = window.pcSynth; if (!s) return;
        s._prog = s._prog || {};
        PARTS.forEach(p => { const n = program(p); if (s._prog[p] !== n) { s._prog[p] = n; s.programChange(CHANNEL[p], n); } });
    }

    // ---------------- chord ----------------
    const CHORDS = { '0,4,7': '', '0,3,7': 'm', '0,4,7,10': '7', '0,4,7,11': 'maj7', '0,3,7,10': 'm7', '0,3,7,11': 'm(maj7)', '0,5,7': 'sus4', '0,2,7': 'sus2',
        '0,5,7,10': '7sus4', '0,3,6': 'dim', '0,3,6,9': 'dim7', '0,3,6,10': 'm7b5', '0,4,8': 'aug', '0,4,7,9': '6', '0,3,7,9': 'm6', '0,2,4,7': 'add9', '0,2,3,7': 'm(add9)',
        '0,2,4,7,10': '9', '0,2,4,7,11': 'maj9', '0,2,3,7,10': 'm9', '0,7': '5', '0,4,10': '7', '0,4,11': 'maj7', '0,3,10': 'm7' };
    function chordName(notes) {
        const pcs = [...new Set(notes.map(m => m % 12))];
        if (!pcs.length) return '';
        const bass = Math.min(...notes) % 12;
        if (pcs.length === 1) return NAMES[bass];
        for (const root of [bass, ...pcs.filter(x => x !== bass)]) {
            const k = CHORDS[pcs.map(x => (x - root + 12) % 12).sort((a, b) => a - b).join()];
            if (k !== undefined && (root === bass || pcs.length > 2)) return NAMES[root] + k + (root === bass ? '' : '/' + NAMES[bass]);
        }
        return '';
    }

    // ---------------- painting ----------------
    function paintKeys() {
        const notes = [...new Set([...pressed.keys(), ...sounding.keys(), ...casio.keys()])].sort((a, b) => a - b);
        document.querySelectorAll('#vkKeys button').forEach(k => k.classList.toggle('dn', notes.includes(Number(k.dataset.m))));
        const text = notes.map(name).join('  '), problem = notes.length ? '' : outputProblem();
        $('vkChord').textContent = chordName(notes) || (notes.length ? text : 'Play a key');
        const tr = globalTranspose, moved = [];
        if (globalOctave) moved.push('Octave ' + (globalOctave > 0 ? '+' : '−') + Math.abs(globalOctave));
        if (tr) moved.push('Transpose ' + (tr > 0 ? '+' : '−') + Math.abs(tr) + (chordName(notes) ? ': sounds ' + chordName(notes.map(m => m + tr + 24)) : ''));
        $('vkNotes').textContent = problem || [text, moved.join(' · ')].filter(Boolean).join('   ');
    }
    function outputProblem() {
        if (!PARTS.some(p => st.on[p])) return 'Turn on U1, U2 or L to hear sound.';
        if (st.out === 'casio' && !midiOutput) return 'The Casio is not connected. Connect it or choose Virtual.';
        if (st.out !== 'casio' && !window.pcSynth) return 'The Virtual sound is not ready yet.';
        return '';
    }
    function range(p) {
        if (!st.on[p]) return 'Off';
        if (!Mixer.gate(p, 1)) return 'Muted in the Mixer';
        const upper = st.on.U1 || st.on.U2;
        if (!st.on.L || !upper) return 'Whole keyboard';
        return p === 'L' ? `${name(LOW)} to ${name(st.split - 1)}` : `${name(st.split)} to ${name(HIGH)}`;
    }
    const press01 = (el, on) => { el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); };
    function paint() {
        PARTS.forEach(p => {
            const card = $('vkLayer-' + p), v = eqState[p][7] ?? 100, r = $('mctrl-vol-' + p);
            card.classList.toggle('mx-armed', st.on[p]);
            press01(card.querySelector('.mx-badge'), st.on[p]);
            card.querySelector('.mx-tone').textContent = currentTone[p]?.text || '—';
            card.querySelector('.mx-cat').textContent = range(p);
            if (Number(r.value) !== v) r.value = v;
            r.style.setProperty('--p', (v / 1.27) + '%');
            $('mctrl-vol-' + p + '-val').textContent = v;
            $('sf2-prog-' + p).value = st.prog[p];
        });
        document.querySelectorAll('#vkScenes button').forEach(b => {
            const s = SCENES[b.dataset.scene];
            press01(b, PARTS.every(p => st.on[p] === s.on.includes(p) && (!st.on[p] || currentTone[p]?.id === s[p])));
        });
        document.querySelectorAll('#vkOuts button').forEach(b => press01(b, b.dataset.out === st.out));
        press01($('vkLabels'), st.labels);
        const upper = ['U1', 'U2'].filter(p => st.on[p]), split = st.on.L && upper.length, at = left(st.split);
        $('vkZones').innerHTML = [...(st.on.L ? [['L', 0, split ? at : 100, 0, 2]] : []), ...upper.map((p, i) => [p, split ? at : 0, split ? 100 - at : 100, upper.length > 1 ? i : 0, upper.length > 1 ? 1 : 2])]
            .map(([p, x, w, row, h]) => `<div class="mx-${p}" style="left:${x}%;width:${w}%;top:${row * 26}px;height:${h * 26 - 2}px">${p}</div>`).join('');
        document.querySelectorAll('#vkKeys button').forEach(k => {
            const m = Number(k.dataset.m), p = layersFor(m)[0] || 'U1';
            k.className = (isBlack(m) ? 'vk-b' : 'vk-w') + ' mx-' + p;
            k.textContent = isBlack(m) ? '' : m % 12 === 0 ? name(m) : st.labels ? NAMES[m % 12] : '';
        });
        $('vkTarget').textContent = 'Knobs: ' + activePart; $('vkTarget').className = 'on mx-' + activePart;
        KNOBS.forEach(([cc]) => {
            const v = eqState[activePart][cc] ?? 64, k = $('vkKnob-' + cc);
            k.querySelector('input').value = v;
            k.querySelector('i').style.transform = `rotate(${Math.round(v / 127 * 270 - 135)}deg)`;
            k.querySelector('output').textContent = v;
        });
        $('vkVelocity').value = st.vel;
        syncPrograms();
        paintKeys();
    }
    let queued = false;
    function refresh() {
        if (!ready || queued) return;
        queued = true;
        Promise.resolve().then(() => { queued = false; paint(); });
    }

    // ---------------- controls ----------------
    function pickScene(key) {
        const s = SCENES[key];
        releaseAll();
        PARTS.forEach(p => { st.on[p] = s.on.includes(p); });
        aimKnobs(); save(); refresh();
        // One tone at a time: a burst of Program Changes and CCs overflows the Casio's MIDI buffer.
        sceneTimers.forEach(clearTimeout);
        sceneTimers = [...s.on].reverse().filter(p => currentTone[p]?.id !== s[p]).map((p, i) => setTimeout(() => Mixer.assign(p, s[p], true), i * 400));
    }
    // A knob is a remote for the same EQ fader, so it sends and saves exactly like the EQ panel.
    function setKnob(cc, v, done) {
        const f = document.querySelector(`.eq-fader[data-cc="${cc}"]`);
        f.value = v;
        f.dispatchEvent(new Event('input'));
        if (done) f.dispatchEvent(new Event('change'));
        refresh();
    }

    function keyAt(x, y) {
        const k = document.elementFromPoint(x, y)?.closest?.('#vkKeys button');
        return k ? { m: Number(k.dataset.m), box: k.getBoundingClientRect() } : null;
    }
    // Like striking nearer the edge of the key: the lower you touch, the louder.
    const velocity = (box, y) => st.vel === 'touch' ? Math.round(45 + 75 * Math.max(0, Math.min(1, (y - box.top) / box.height))) : Number(st.vel);

    // The knobs only act on layers that are on.
    function aimKnobs(next) {
        const on = PARTS.filter(p => st.on[p]);
        if (!on.length || (!next && on.includes(activePart))) return;
        switchEQ(on[(on.indexOf(activePart) + 1) % on.length]);
    }

    function initKeys() {
        const kb = $('vkKeys');
        for (let m = LOW; m <= HIGH; m++) {
            const k = document.createElement('button');
            k.type = 'button'; k.tabIndex = -1; k.dataset.m = m;
            k.setAttribute('aria-label', name(m));
            k.style.left = (isBlack(m) ? left(m) - W * .31 : left(m)) + '%';
            k.style.width = (isBlack(m) ? W * .62 : W) + '%';
            kb.appendChild(k);
        }
        const move = e => {
            const hit = keyAt(e.clientX, e.clientY), old = pointers.get(e.pointerId), m = hit ? hit.m : null;
            if (m === old) return;
            pointers.set(e.pointerId, m);
            if (old != null) release(old, e.pointerId);
            if (hit) press(m, e.pointerId, velocity(hit.box, e.clientY));
        };
        kb.addEventListener('pointerdown', e => {
            if (e.button) return;
            e.preventDefault();
            try { kb.setPointerCapture(e.pointerId); } catch (x) {}
            pointers.set(e.pointerId, null);
            move(e);
        });
        kb.addEventListener('pointermove', e => { if (pointers.has(e.pointerId)) move(e); });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => kb.addEventListener(t, e => {
            const m = pointers.get(e.pointerId);
            pointers.delete(e.pointerId);
            if (m != null) release(m, e.pointerId);
        }));
        kb.addEventListener('contextmenu', e => e.preventDefault());
        // Screen readers activate a key with a click that has no pointer behind it.
        kb.addEventListener('click', e => {
            const k = e.target.closest('button');
            if (!k || e.detail) return;
            const m = Number(k.dataset.m);
            press(m, 'click', 90); setTimeout(() => release(m, 'click'), 500);
        });
    }

    function initTyping() {
        const active = () => $('view-synth').classList.contains('active');
        document.addEventListener('keydown', e => {
            if (!active() || e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.target.closest?.('select, textarea, input:not([type=range])')) return;
            const i = PC_KEYS.indexOf(e.code);
            if (i >= 0) {
                const m = pcBase + i;
                if (m > HIGH || typed.has(e.code)) return;
                e.preventDefault();
                typed.set(e.code, m);
                press(m, e.code, st.vel === 'touch' ? 90 : Number(st.vel));
            } else if (e.code === 'KeyZ' || e.code === 'KeyX') {
                pcBase = Math.max(LOW, Math.min(84, pcBase + (e.code === 'KeyZ' ? -12 : 12)));
                $('vkPcBase').textContent = name(pcBase);
            } else if (e.code === 'Space' && !e.target.closest?.('button, summary, input')) {
                e.preventDefault(); setSustain(true);
            }
        });
        document.addEventListener('keyup', e => {
            if (typed.has(e.code)) { const m = typed.get(e.code); typed.delete(e.code); release(m, e.code); }
            else if (e.code === 'Space' && active() && !e.target.closest?.('button, summary, input')) setSustain(false);
        });
        window.addEventListener('blur', releaseAll);
        window.addEventListener('pagehide', releaseAll);
        document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
        document.querySelectorAll('.nav-tab').forEach(t => t.addEventListener('click', () => {
            releaseAll();
            if (t.dataset.target === 'view-synth') { aimKnobs(); refresh(); requestAnimationFrame(() => scrollTo(pcBase)); }
        }));
    }
    function scrollTo(m) { const b = $('vkScroll'); b.scrollLeft = left(m) / 100 * b.scrollWidth - 8; }

    function init() {
        $('vkScenes').innerHTML = Object.keys(SCENES).map(s => `<button type="button" data-scene="${s}">${s}</button>`).join('');
        $('vkOuts').innerHTML = OUTS.map(([k, l]) => `<button type="button" data-out="${k}">${l}</button>`).join('');
        $('vkLayers').innerHTML = PARTS.map(p => `<div class="mx-layer mx-${p}" id="vkLayer-${p}" data-part="${p}">
            <div class="mx-head"><button type="button" class="mx-badge" aria-label="Turn layer ${p} on or off">${p}</button>
            <div class="mx-title"><div class="mx-tone"></div><div class="mx-cat"></div></div>
            <button type="button" class="vk-change" aria-label="Change the ${p} tone in the Mixer">Change</button></div>
            <label class="mx-vol">Vol <input type="range" id="mctrl-vol-${p}" min="0" max="127" aria-label="${p} volume"><b class="mx-val" id="mctrl-vol-${p}-val"></b></label>
        </div>`).join('');
        $('vkKnobs').innerHTML = KNOBS.map(([cc, l]) => `<div class="vk-knobbox" id="vkKnob-${cc}"><label class="vk-knob"><i></i><input type="range" min="0" max="127" aria-label="${l}"></label>${l}<output></output></div>`).join('');
        $('vkProgs').innerHTML = PARTS.map(p => `<label>${p} <select id="sf2-prog-${p}"><option value="-1">Automatic, from the tone</option>${GM_INSTRUMENTS.map(g => `<optgroup label="${g.name}">${g.programs.map(([n, t]) => `<option value="${n}">${t}</option>`).join('')}</optgroup>`).join('')}</select></label>`).join('');
        $('vkExtra').innerHTML = `<option value="">Same as U1, U2 and L</option><optgroup label="Blends">${Object.keys(BLENDS).map(b => `<option>${b}</option>`).join('')}</optgroup>` +
            GM_INSTRUMENTS.map(g => `<optgroup label="${g.name}">${g.programs.map(([n, t]) => `<option value="${n}">${t}</option>`).join('')}</optgroup>`).join('');
        $('vkExtra').value = st.extra;
        $('vkExtra').addEventListener('change', e => { casioStop(); st.extra = e.target.value; save(); syncExtra(); });
        const gain = $('vkGain'), showGain = () => { $('vkGainVal').textContent = st.gain; gain.style.setProperty('--p', st.gain + '%'); };
        gain.value = st.gain; showGain();
        gain.addEventListener('input', () => { st.gain = Number(gain.value); applyGain(); showGain(); });
        gain.addEventListener('change', save);
        $('vkMore').addEventListener('toggle', showDelay);
        setInterval(() => { if ($('vkMore').open && !document.hidden && $('view-synth').classList.contains('active')) showDelay(); }, 2000);
        initKeys();
        initTyping();

        $('vkScenes').addEventListener('click', e => { const b = e.target.closest('button'); if (b) pickScene(b.dataset.scene); });
        $('vkOuts').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; releaseAll(); st.out = b.dataset.out; save(); refresh(); });
        PARTS.forEach(p => {
            const card = $('vkLayer-' + p), r = $('mctrl-vol-' + p);
            card.querySelector('.mx-badge').addEventListener('click', () => { releaseAll(); st.on[p] = !st.on[p]; if (st.on[p]) switchEQ(p); else aimKnobs(); save(); refresh(); });
            card.querySelector('.vk-change').addEventListener('click', () => {
                document.querySelector('.nav-tab[data-target="view-mixer"]').click();
                switchEQ(p);
                document.querySelector('.mx-browser').scrollIntoView({ block: 'start' });
            });
            r.addEventListener('input', () => Mixer.setVolume(p, Number(r.value)));
            r.addEventListener('change', () => saveAppState());
            $('sf2-prog-' + p).addEventListener('change', e => { st.prog[p] = Number(e.target.value); save(); refresh(); });
        });
        KNOBS.forEach(([cc]) => {
            const knob = $('vkKnob-' + cc).querySelector('.vk-knob'), input = knob.querySelector('input');
            input.addEventListener('input', () => setKnob(cc, Number(input.value)));
            input.addEventListener('change', () => setKnob(cc, Number(input.value), true));
            let from = null;
            knob.addEventListener('pointerdown', e => { e.preventDefault(); input.focus({ preventScroll: true }); knob.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, v: Number(input.value) }; });
            const at = e => Math.round(Math.max(0, Math.min(127, from.v + (from.y - e.clientY + e.clientX - from.x) * .7)));
            knob.addEventListener('pointermove', e => { if (from) setKnob(cc, at(e)); });
            knob.addEventListener('pointerup', e => { if (from) { setKnob(cc, at(e), true); from = null; } });
            knob.addEventListener('pointercancel', () => { from = null; });
        });
        $('vkTarget').addEventListener('click', () => aimKnobs(true));
        $('vkSustain').addEventListener('click', () => setSustain(!sustain));
        $('vkLabels').addEventListener('click', () => { st.labels = !st.labels; save(); refresh(); });
        $('vkVelocity').addEventListener('change', e => { st.vel = e.target.value; save(); });
        const moveSplit = d => { const i = WHITES.indexOf(st.split) + d; if (i < 1 || i > WHITES.length - 2) return; releaseAll(); st.split = WHITES[i]; save(); refresh(); };
        $('vkSplitDown').addEventListener('click', () => moveSplit(-1));
        $('vkSplitUp').addEventListener('click', () => moveSplit(1));
        const slide = d => { const b = $('vkScroll'); b.scrollBy({ left: d * b.scrollWidth * 7 / WHITES.length, behavior: 'smooth' }); };
        $('vkLeft').addEventListener('click', () => slide(-1));
        $('vkRight').addEventListener('click', () => slide(1));
        ready = true;
        paint();
    }
    return { init, refresh, external, releaseAll, program, casioNote, casioPedal, casioStop, engineReady() { syncExtra(); applyGain(); }, get extra() { return st.extra !== ''; } };
})();
