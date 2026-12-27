/* LAYER TEST (v395) -- finds out, with the microphone, whether U1, U2 and L change each other's sound.
   Plays the same chord on the Casio with the tones loaded now, alone and together, on every layer, with and without
   Bypass EQ, twice each. The recording is measured here and thrown away: only numbers and MIDI messages are shared.
   MIX TEST (v400) -- the same measurement on whole mixes, each in its Room: is one layer too loud, do notes cancel out,
   does the reverb pile up. It changes no preset.
   The app state is not saved while it runs (see saveAppState) and is put back at the end, also when it is stopped. */
const LayerTest = (() => {
    const PARTS = ['U1', 'U2', 'L'], CHORD = [60, 64, 67], VELOCITY = 90, REPS = 2;
    const HOLD = 1500, TAKE = 2300;                 // ms: note off, end of the recording of one take
    const N = 16384, LOW = 36, HIGH = 120;          // FFT size; spectrum in semitones, MIDI notes 36 to 120
    const STRONG = { 74: 20, 71: 110, 91: 127, 93: 127, 94: 127 }; // EQ far from normal, for the layer that stays silent
    // Two sounds share the keys (U1 + U2); with three, L plays the left hand, as with SPLIT on the Casio.
    // SPACE PAD fills an empty L: a tone left there could change the automatic volume of the other two.
    const BOTH = [48, 55, 64, 67, 72], LEFT = [48, 55], RIGHT = [60, 64, 67, 72], EMPTY = 510;
    const MIXES = [
        { name: 'Piano + pad', room: 'Hall', tones: [1, 490] },
        { name: 'Piano + strings', room: 'Hall', tones: [2, 271] },
        { name: 'Piano + pad, strings on the left hand', room: 'Live', tones: [1, 490, 276] },
        { name: 'Piano + brass', room: 'Live', tones: [4, 308] },
        { name: 'Electric piano + pad', room: 'Studio', tones: [36, 492] },
        { name: 'Organ + strings', room: 'Live', tones: [92, 271] },
        { name: 'Pad + lead', room: 'Hall', tones: [490, 416] },
        { name: 'Strings + brass', room: 'Hall', tones: [271, 308] }
    ];
    const MIX_TAKE = 3000; // longer than TAKE: the end of the reverb counts here
    const $ = id => document.getElementById(id);
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const db = p => 10 * Math.log10(p + 1e-12), pow = d => 10 ** (d / 10);
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    let running = '', stop = false, report = null, mic = null;

    const say = t => { $(running === 'match' ? 'vkMatchOut' : 'layerTestOut').textContent = t; };
    const check = () => { if (stop) throw new Error('Stopped. Your tones and EQ are back.'); };
    async function wait(ms) { for (const end = Date.now() + ms; Date.now() < end;) { check(); await sleep(Math.min(100, Math.max(1, end - Date.now()))); } }

    // ---------------------------------------------------------------- microphone
    async function openMic() {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser gives no access to the microphone.');
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
        } catch (e) { throw new Error(e.name === 'NotFoundError' ? 'No microphone found.' : 'Microphone blocked. Tap the lock icon next to the address, then Permissions, and allow the microphone.'); }
        const ctx = new AudioContext(), chunks = [];
        const close = () => { stream.getTracks().forEach(t => t.stop()); return ctx.close().catch(() => {}); };
        try {
            await ctx.resume();
            const code = 'registerProcessor("mic-tap",class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1024);this.n=0}process(i){const c=i[0][0];if(c){this.b.set(c,this.n);this.n+=c.length;if(this.n>=1024){this.port.postMessage(this.b.slice());this.n=0}}return true}})';
            const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
            await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
            const tap = new AudioWorkletNode(ctx, 'mic-tap', { numberOfOutputs: 1 });
            tap.port.onmessage = e => chunks.push(e.data);
            ctx.createMediaStreamSource(stream).connect(tap);
            tap.connect(ctx.destination); // keeps it running; its output is silent
        } catch (e) { await close(); throw e; }
        const s = stream.getAudioTracks()[0].getSettings();
        return {
            rate: ctx.sampleRate, close,
            info: { rate: ctx.sampleRate, autoGain: s.autoGainControl ?? null, noiseSuppression: s.noiseSuppression ?? null, echoCancellation: s.echoCancellation ?? null },
            start() { chunks.length = 0; },
            read() { const out = new Float32Array(chunks.length * 1024); chunks.forEach((c, i) => out.set(c, i * 1024)); return out; }
        };
    }

    // ---------------------------------------------------------------- measuring
    function fft(re, im) {
        const n = re.length;
        for (let i = 1, j = 0; i < n; i++) {
            let bit = n >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
        }
        for (let len = 2; len <= n; len <<= 1) {
            const half = len >> 1, step = -2 * Math.PI / len;
            for (let k = 0; k < half; k++) {
                const c = Math.cos(step * k), s = Math.sin(step * k);
                for (let i = k; i < n; i += len) {
                    const j = i + half, a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c;
                    re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b;
                }
            }
        }
    }
    // Power per semitone, averaged over the window from..to (seconds).
    function spectrum(x, rate, from, to) {
        const out = new Float64Array(HIGH - LOW + 1), end = Math.min(x.length, Math.round(to * rate));
        let frames = 0;
        for (let at = Math.round(from * rate); at + N <= end; at += N >> 1, frames++) {
            const re = new Float64Array(N), im = new Float64Array(N);
            for (let i = 0; i < N; i++) re[i] = x[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
            fft(re, im);
            for (let k = 1; k < N / 2; k++) {
                const s = Math.round(69 + 12 * Math.log2(k * rate / N / 440)) - LOW;
                if (s >= 0 && s < out.length) out[s] += (re[k] * re[k] + im[k] * im[k]) / (N * N / 16);
            }
        }
        if (!frames) throw new Error('The microphone stopped sending sound. Try again.');
        return out.map(v => v / frames);
    }
    function measure(x, rate) {
        const spec = spectrum(x, rate, 0.3, 1.45), w = Math.round(rate * 0.02), env = [];
        let peak = 0;
        for (let i = 0; i + w <= x.length; i += w) {
            let e = 0;
            for (let j = i; j < i + w; j++) { e += x[j] * x[j]; peak = Math.max(peak, Math.abs(x[j])); }
            env.push(e / w);
        }
        const top = Math.max(...env.slice(0, 75));
        return {
            level: +db(spec.reduce((a, b) => a + b, 0)).toFixed(1), attack: env.findIndex(e => e >= top / 2) * 20,
            tail: +(db(mean(env.slice(95, 110))) - db(top)).toFixed(1), peak: +peak.toFixed(3), env: env.filter((_, i) => i % 5 === 0).map(e => Math.round(db(e) * 2) / 2), spec: [...spec].map(p => Math.round(db(p) * 2) / 2)
        };
    }

    const level = s => db(s.reduce((a, d) => a + pow(d), 0));
    const average = specs => specs[0].map((_, i) => db(mean(specs.map(s => pow(s[i])))));
    // How different two spectra are: loudness (dB), and tone colour once loudness is taken out (dB).
    function compare(a, b, floor) {
        const top = Math.max(...a, ...b), d = [], w = [];
        a.forEach((v, i) => {
            const m = Math.max(v, b[i]);
            if (m > top - 35 && m > floor[i] + 8) { d.push(Math.max(-30, Math.min(30, Math.max(v, floor[i]) - Math.max(b[i], floor[i])))); w.push(m - (top - 35)); }
        });
        const mid = d.length ? median(d) : 0, sum = w.reduce((x, y) => x + y, 0) || 1;
        return { level: level(a) - level(b), colour: d.reduce((x, v, i) => x + Math.abs(v - mid) * w[i], 0) / sum };
    }
    // Semitones that b is above a (0 when they already match best in place).
    function shift(a, b) {
        const flat = s => { const t = Math.max(...s); return s.map(v => Math.max(0, v - t + 40)); }, x = flat(a), y = flat(b);
        const match = k => {
            let xy = 0, xx = 0, yy = 0;
            for (let i = 0; i < x.length; i++) { const v = y[i + k] ?? 0; xy += x[i] * v; xx += x[i] * x[i]; yy += v * v; }
            return xy / Math.sqrt(xx * yy || 1);
        };
        let best = 0;
        for (let k = -24; k <= 24; k++) if (match(k) > match(best)) best = k;
        return match(best) > match(0) + 0.1 ? best : 0;
    }

    function results(cases, floor) {
        const find = (mode, id) => cases.find(c => c.mode === mode && c.id === id), avg = c => average(c.reps.map(r => r.spec));
        const own = c => compare(c.reps[0].spec, c.reps[1].spec, floor);
        const usual = { level: median(cases.map(c => Math.abs(own(c).level))), colour: median(cases.map(c => own(c).colour)) };
        const judge = (title, a, b, specA, specB, min) => {
            const d = compare(specA, specB, floor), n = [...a, ...b].map(own);
            const limit = k => Math.max(min[k], 2.5 * Math.max(usual[k], ...n.map(x => Math.abs(x[k]))));
            const semis = shift(specB, specA);
            return { title, level: +d.level.toFixed(1), colour: +d.colour.toFixed(1), semitones: semis, limitLevel: +limit('level').toFixed(1), limitColour: +limit('colour').toFixed(1),
                different: semis !== 0 || Math.abs(d.level) > limit('level') || d.colour > limit('colour') };
        };
        const pair = (title, a, b) => judge(title, [a], [b], avg(a), avg(b), { level: 1.5, colour: 2 });
        const out = [];
        ['EQ', 'Bypass'].forEach(mode => {
            ['A', 'B'].forEach(t => ['U2', 'L'].forEach(p => out.push(pair(`${mode}: tone ${t} on ${p} vs on U1`, find(mode, t + '@' + p), find(mode, t + '@U1')))));
            const a = find(mode, 'A@U1'), b = find(mode, 'B@U2'), both = find(mode, 'A@U1+B@U2'), x = avg(a), y = avg(b);
            // Same notes on two layers add up unevenly, so only a clear difference counts here.
            out.push(judge(`${mode}: A and B together vs the sum of each alone`, [both], [a, b], avg(both), x.map((v, i) => db(pow(v) + pow(y[i]))), { level: 2.5, colour: 4 }));
        });
        out.push(pair('Interference: A on U1 while the EQ of U2 is at the extreme', find('EQ', 'A@U1 leak U2'), find('EQ', 'A@U1')));
        out.push(pair('Interference: B on U2 while the EQ of U1 is at the extreme', find('EQ', 'B@U2 leak U1'), find('EQ', 'B@U2')));
        out.push(pair('Profile: A on U1 with EQ vs Bypass', find('EQ', 'A@U1'), find('Bypass', 'A@U1')));
        out.push(pair('Profile: B on U2 with EQ vs Bypass', find('EQ', 'B@U2'), find('Bypass', 'B@U2')));
        return { usual: { level: +usual.level.toFixed(1), colour: +usual.colour.toFixed(1) }, list: out };
    }

    const text = r => [
        `A = ${r.tones.U1}   B = ${r.tones.U2}   C = ${r.tones.L}`,
        `Normal variation between two equal takes: volume ${r.usual.level} dB, tone colour ${r.usual.colour} dB`,
        ...r.results.map(x => `${x.different ? 'DIFFERENT' : 'same     '}  ${x.title}: volume ${x.level > 0 ? '+' : ''}${x.level} dB, tone colour ${x.colour} dB${x.semitones ? `, pitch ${x.semitones > 0 ? '+' : ''}${x.semitones} semitones` : ''}`),
        ...r.notes
    ].join('\n');

    // ---------------------------------------------------------------- the test
    async function session(work) {
        const start = performance.now(), out = midiOutput, input = midiInput, send = out.send, midi = [], cases = [];
        const stamp = (dir, d) => midi.push(Math.round(performance.now() - start) + dir + [...d].map(b => b.toString(16).padStart(2, '0')).join(' '));
        const heard = e => { if (e.data[0] < 0xF0) stamp('<', e.data); };
        const before = { eq: JSON.parse(JSON.stringify(eqState)), manual: { ...volManual }, bypass: eqBypass, part: activePart, room: currentEnv };
        const ids = PARTS.map(p => currentTone[p].id), names = Object.fromEntries(PARTS.map(p => [p, currentTone[p].text]));
        const notes = (keys, on) => Object.entries(keys).forEach(([p, list]) => list.forEach(n => {
            const m = [(on ? 0x90 : 0x80) | CHANNEL[p], n, on ? VELOCITY : 0];
            if (Virtual.owns(p)) Virtual.fromCasio(m); else out.send(m);
        }));
        let held = {};
        const quiet = () => { notes(held, false); held = {}; Virtual.dropHeld(); PARTS.forEach(p => out.send([0xB0 | CHANNEL[p], 120, 0])); };
        const load = async list => { for (const [i, p] of PARTS.entries()) { Mixer.assign(p, list[i], true); await sleep(400); } };
        let floor, done = 0;

        // keys: the notes of each layer that sounds. leak: a silent layer whose EQ goes to the extreme meanwhile.
        async function take({ mode, id, keys, leak, total, label, length = TAKE }) {
            check();
            say(`${++done} of ${total}: ${label}, ${id}\nKeep the room quiet and do not touch the keyboard or the app.`);
            const eq = v => Object.keys(STRONG).forEach(cc => sendCC(leak, Number(cc), v(cc)));
            if (leak) { eq(cc => STRONG[cc]); await wait(250); }
            mic.start();
            held = keys;
            notes(keys, true);
            await wait(HOLD);
            notes(keys, false);
            await wait(length - HOLD);
            const m = measure(mic.read(), mic.rate);
            quiet();
            if (leak) eq(cc => eqState[leak][cc]);
            await wait(250);
            if (level(m.spec) < level(floor) + 10) throw new Error(Object.keys(keys).some(Virtual.owns) ? 'The microphone does not hear Virtual. Check the cable to AUDIO IN, raise the volume of this device a little and try again.' : 'The microphone does not hear the Casio well. Raise its volume, unplug the headphones, or bring this device closer, and try again.');
            let c = cases.find(x => x.mode === mode && x.id === id);
            if (!c) cases.push(c = { mode, id, volume: Object.keys(keys).map(p => eqState[p][7]), reps: [] });
            c.reps.push(m);
            return m;
        }

        try {
            out.send = m => { stamp('>', m); return send.call(out, m); };
            input?.addEventListener('midimessage', heard);
            say('Listening to the room. Keep it quiet.');
            quiet();
            await wait(600);
            mic.start();
            await wait(1600);
            floor = [...spectrum(mic.read(), mic.rate, 0, 1.45)].map(db);
            await work({ ids, load, take });
        } finally {
            say('Putting your tones and EQ back.');
            eqBypass = before.bypass;
            currentEnv = before.room;
            try {
                if (midiOutput === out) {
                    quiet();
                    await load(ids);
                    await sleep(600);
                }
                PARTS.forEach(p => { // anything set by hand or by a preset that the tone's own profile does not know
                    Object.entries(before.eq[p]).forEach(([cc, v]) => { if (eqState[p][cc] !== v) { eqState[p][cc] = v; if (!(eqBypass && PROFILE_CCS.has(Number(cc)))) sendCC(p, Number(cc), v); } });
                    if (before.manual[p]) markVolumeManual(p, before.eq[p][7]);
                });
                switchEQ(before.part);
            } finally {
                out.send = send;
                input?.removeEventListener('midimessage', heard);
            }
        }
        const info = [];
        if (mic.info.autoGain) info.push('Note: this device adjusts the microphone volume by itself, so the volume numbers are less reliable.');
        if (cases.some(c => c.reps.some(x => x.peak > 0.98))) info.push('Note: the sound was too loud for the microphone. Lower the Casio volume and repeat.');
        return { app: V, date: new Date().toISOString(), tones: names, octave: globalOctave, transpose: globalTranspose, environment: currentEnv, output: out.name, mic: mic.info,
            notes: info, floor: floor.map(v => Math.round(v)), firstNote: LOW, cases, midi, exactFloor: floor };
    }

    async function layerTest() {
        const total = 32, { exactFloor, ...data } = await session(async ({ ids, load, take }) => {
            let done = 0;
            for (const mode of ['EQ', 'Bypass']) {
                eqBypass = mode === 'Bypass';
                // The three tones go round the layers, so no tone is ever on two of them.
                for (const [order, list] of [
                    [[0, 1, 2], [['A@U1', ['U1']], ['B@U2', ['U2']], ['A@U1+B@U2', ['U1', 'U2']], ...(mode === 'EQ' ? [['A@U1 leak U2', ['U1'], 'U2'], ['B@U2 leak U1', ['U2'], 'U1']] : [])]],
                    [[1, 2, 0], [['B@U1', ['U1']], ['A@L', ['L']]]],
                    [[2, 0, 1], [['A@U2', ['U2']], ['B@L', ['L']]]]
                ]) {
                    say(`Loading tones (${done} of ${total})`);
                    await load(order.map(i => ids[i]));
                    await wait(2600); // the last pitch re-send arrives 2.2 s after a tone change
                    for (let i = 0; i < REPS; i++) for (const [id, parts, leak] of list) {
                        await take({ mode, id, keys: Object.fromEntries(parts.map(p => [p, CHORD])), leak, total, label: mode === 'EQ' ? 'your EQ' : 'Bypass EQ' });
                        done++;
                    }
                }
            }
        });
        const r = results(data.cases, exactFloor);
        return { kind: 'layer', ...data, usual: r.usual, results: r.list };
    }

    // ---------------------------------------------------------------- whole mixes
    async function mixTest() {
        const lists = MIXES.map(m => {
            const three = m.tones.length > 2, keys = { U1: three ? RIGHT : BOTH, U2: three ? RIGHT : BOTH, ...(three ? { L: LEFT } : {}) };
            const pick = parts => Object.fromEntries(parts.map(p => [p, keys[p]]));
            return [...Object.keys(keys).map(p => [p]), ['U1', 'U2'], ...(three ? [['U1', 'U2', 'L']] : [])].map(parts => ({ id: parts.join('+'), keys: pick(parts) }));
        });
        const total = lists.reduce((n, l) => n + l.length * REPS, 0), used = [];
        const { exactFloor, ...data } = await session(async ({ load, take }) => {
            eqBypass = false;
            for (const [i, m] of MIXES.entries()) {
                say(`Loading ${m.name}, ${m.room} (mix ${i + 1} of ${MIXES.length})`);
                currentEnv = m.room;
                await load([m.tones[0], m.tones[1], m.tones[2] ?? EMPTY]);
                await wait(2600);
                used.push({ name: m.name, room: m.room, layers: Object.fromEntries(PARTS.slice(0, m.tones.length).map(p => [p, { tone: currentTone[p].text, eq: Object.fromEntries([7, ...PROFILE_CCS].map(cc => [cc, eqState[p][cc]])) }])) });
                for (let k = 0; k < REPS; k++) for (const x of lists[i]) await take({ mode: m.name, ...x, total, label: `${m.name}, ${m.room}`, length: MIX_TAKE });
            }
        });
        return { kind: 'mix', ...data, mixes: used, results: used.map(m => mixResult(m, data.cases.filter(c => c.mode === m.name), exactFloor)) };
    }
    const NOTE = n => ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][n % 12] + (Math.floor(n / 12) - 1);
    function mixResult(m, cases, floor) {
        const spec = id => average(cases.find(c => c.id === id).reps.map(r => r.spec)), alone = Object.keys(m.layers).map(spec);
        const all = cases[cases.length - 1], both = spec(all.id), top = Math.max(...both);
        const loudest = both.map((_, i) => Math.max(...alone.map(a => a[i])));
        // A note that is clearly weaker with every layer than with the loudest layer by itself, in both takes.
        const lost = both.map((_, i) => ({ note: LOW + i, by: +(loudest[i] - Math.max(...all.reps.map(r => r.spec[i]))).toFixed(1) }))
            .filter((x, i) => loudest[i] > top - 20 && loudest[i] > floor[i] + 12 && x.by >= 3);
        return { name: m.name, levels: alone.map(a => +level(a).toFixed(1)), together: +level(both).toFixed(1), tails: Object.keys(m.layers).concat(all.id).map(id => +mean(cases.find(c => c.id === id).reps.map(r => r.tail)).toFixed(1)), lost };
    }
    const mixText = r => [...r.results.map((x, i) => {
        const names = Object.values(r.mixes[i].layers).map(l => l.tone.replace(/^\d+\.?\s*/, ''));
        return `${x.name} (${r.mixes[i].room})\n  ` + names.map((n, k) => `${n} ${k ? `${x.levels[k] - x.levels[0] >= 0 ? '+' : ''}${(x.levels[k] - x.levels[0]).toFixed(1)} dB` : '0 dB'}`).join(', ') +
            `\n  Notes that get weaker together: ${x.lost.length ? x.lost.map(l => `${NOTE(l.note)} -${l.by} dB`).join(', ') : 'none'}`;
    }), ...r.notes].join('\n');

    // MATCH (v405): the same chord on a Casio piano and on the Virtual piano, as they reach the room, to give Virtual the
    // same volume. It only turns Virtual up or down, inside a range where it does not distort.
    const GAIN = [0.2, 8];
    // The two takes are made on a Casio piano (U1) and the Virtual piano (U2); returns the level of the Casio's.
    async function matchRounds({ ids, load, take }, total) {
        await load([1, 1001, ids[2] === 1 || ids[2] === 1001 ? EMPTY : ids[2]]);
        await wait(2600);
        const first = Virtual.gain;
        let off = 0, asked = 0, ref = 0;
        try {
            for (let round = 1; round <= 2; round++) {
                const casio = await take({ mode: 'casio', id: 'Casio', keys: { U1: CHORD }, total, label: 'Match' });
                const virtual = await take({ mode: 'virtual', id: 'Virtual', keys: { U2: CHORD }, total, label: 'Match' });
                ref = level(casio.spec);
                off = ref - level(virtual.spec);
                if (round === 2 && Math.abs(off) <= 1) break;
                asked = Virtual.gain * 10 ** (off / 20);
                Virtual.setGain(Math.max(GAIN[0], Math.min(GAIN[1], asked)));
            }
        } catch (e) { Virtual.setGain(first); throw e; }
        matched = asked > GAIN[1] * 1.12 ? 'Virtual is still softer than the Casio. Raise the volume of this device a little and match again.'
            : asked && asked < GAIN[0] / 1.12 ? 'Virtual is still louder than the Casio. Lower the volume of this device and match again.'
            : 'Matched: Virtual now sounds as loud as the Casio. Keep the volume of this device where it is.';
        return ref;
    }
    async function match() { await session(async s => { await matchRounds(s, 4); }); }
    let matched = '';

    // VIRTUAL LEVEL TEST (v409): no microphone, no cable, no Casio. The output of the sound engine is measured inside the
    // app: the Virtual piano first, then each .sf2 of the player on its own. Each file gets the volume that makes it as loud
    // as that piano (the volume of a layer is CC7, so a file goes up to 127). Virtual against the Casio is Match's job.
    const FILE_LEVEL = [20, 127];
    const FRAMES = new Float32Array(2048);
    async function digitalTake(notes) {
        const an = window.pcSynth.analyser; let sum = 0, n = 0;
        notes.forEach(k => Virtual.fromCasio([0x90 | CHANNEL.U2, k, VELOCITY]));
        for (const t0 = Date.now(); Date.now() - t0 < 1600;) {
            await wait(40);
            if (Date.now() - t0 < 300) continue;
            an.getFloatTimeDomainData(FRAMES);
            let e = 0; for (const v of FRAMES) e += v * v;
            sum += e / FRAMES.length; n++;
        }
        notes.forEach(k => Virtual.fromCasio([0x80 | CHANNEL.U2, k, 0]));
        await wait(1500);
        return db(sum / n);
    }
    async function levelsRun() {
        if (!(window.pcSynth?.analyser && Virtual.power)) return say(Virtual.power ? 'The Virtual sound is not ready yet.' : 'Turn Virtual on in the Mixer first.');
        const files = Virtual.files;
        if (!files.length) return say('Add your .sf2 sounds in Virtual first.');
        if (PARTS.some(p => Mixer.gate(p, 1) === 0)) return say('Turn off Mute and Solo in the Mixer first.');
        running = 'levels'; stop = false; paint();
        const before = currentTone.U2?.id, lines = [];
        const hide = () => { if (document.hidden) stop = true; }; // timers slow down in the background
        document.addEventListener('visibilitychange', hide);
        const use = async (id, name) => {
            say(`${name}\nKeep this page open. No microphone is used.`);
            Mixer.assign('U2', id, true);
            await wait(600);
            for (let i = 0; i < 300 && !(id < 10000 || Virtual.fileReady(id)); i++) await wait(200); // big files take a while to load
            await wait(1200);
        };
        try {
            await use(1001, 'Virtual piano (reference)');
            const ref = await digitalTake(CHORD);
            if (ref < -70) throw new Error('Virtual made no sound. Check that Virtual is on and the volume of U2 is up in the Mixer.');
            for (const f of files) {
                await use(f.id, f.name);
                let now = f.level, off = 0;
                for (let round = 1; round <= 3; round++) {
                    off = ref - await digitalTake(CHORD);
                    if (!isFinite(off)) throw new Error(f.name + ' made no sound.');
                    if (Math.abs(off) <= 0.5) break;
                    now = Math.max(FILE_LEVEL[0], Math.min(FILE_LEVEL[1], now * 10 ** (off / 40))); // CC7 acts squared: twice the dB
                    Virtual.setLevel(f.id, now);
                    await wait(500);
                }
                lines.push(`${f.name}: volume ${f.level} → ${Math.round(now)}` + (Math.abs(off) > 1.5 ? (off > 0 ? ' (still softer than the piano)' : ' (still louder than the piano)') : ' ✓'));
            }
            say((lines.every(l => l.endsWith('✓')) ? 'Done. Every file is now as loud as the Virtual piano:\n' : 'Done, but not every file reached the level of the Virtual piano:\n') + lines.join('\n') + '\n\nNow use Match the Casio volume, or the volume of this device, to set Virtual against the Casio.');
        } catch (e) { say(e.message + (lines.length ? '\n\nDone before that:\n' + lines.join('\n') : '')); }
        document.removeEventListener('visibilitychange', hide);
        Virtual.dropHeld();
        if (before && currentTone.U2?.id !== before) Mixer.assign('U2', before, true);
        running = ''; paint();
    }
    async function run(kind) {
        if (running) { stop = true; return; }
        if (kind === 'levels') return levelsRun();
        if (!midiOutput) return say('No Casio connected. Connect it and try again.');
        if (kind === 'layer' && new Set(PARTS.map(p => currentTone[p]?.id)).size < 3) return say('Load a different tone on U1, U2 and L first.');
        if (kind === 'layer' && PARTS.some(Virtual.owns)) return say('Load Casio tones on U1, U2 and L first: a Virtual sound does not come out of the Casio.');
        if (PARTS.some(p => Mixer.gate(p, 1) === 0)) return say('Turn off Mute and Solo in the Mixer first.');
        running = kind; stop = false; report = null;
        if (kind === 'layer') Pitch.samePitch(true);
        paint();
        const hide = () => { if (document.hidden) stop = true; }; // timers slow down in the background
        let lock = null;
        try {
            say('Allow the microphone to continue.');
            mic = await openMic();
            document.addEventListener('visibilitychange', hide);
            lock = await navigator.wakeLock?.request('screen').catch(() => null);
            if (kind === 'match') { await match(); say(matched); }
            else report = await (kind === 'mix' ? mixTest() : layerTest());
        } catch (e) { say(e.message); }
        document.removeEventListener('visibilitychange', hide);
        lock?.release().catch(() => {});
        await mic?.close();
        mic = null; running = '';
        if (kind === 'layer') Pitch.samePitch(false);
        paint();
        if (report) await share();
    }

    // ---------------------------------------------------------------- sending
    const summary = () => (report.kind === 'mix' ? mixText : text)(report);
    async function share() {
        const pat = ghPat(), state = s => say(s + '\n\n' + summary());
        if (!pat) return state('Done. No GitHub token on this device: tap Copy result and paste it in the chat.');
        state('Sending to GitHub…');
        const file = `telemetry/${report.kind}-test-` + report.date.slice(0, 19).replace(/:/g, '-') + '.json';
        try {
            const res = await fetch(`https://api.github.com/repos/${RepertoireSync.repoPath}/contents/${file}`, { method: 'PUT', headers: { Authorization: `token ${pat}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: `chore(telemetry): ${report.kind} test`, content: btoa(unescape(encodeURIComponent(JSON.stringify(report)))) }), signal: AbortSignal.timeout(20000) });
            if (!res.ok) throw new Error([401, 403, 404].includes(res.status) ? 'GitHub did not accept the token (check it in Settings)' : 'GitHub answered ' + res.status);
            state('Sent to GitHub ✓');
        } catch (e) { state((e.message.startsWith('GitHub') ? e.message : 'No internet') + '. Tap Copy result and paste it in the chat.'); }
    }
    async function copy() {
        const { midi, ...short } = report; // the MIDI list is too long to paste
        try { await navigator.clipboard.writeText(summary() + '\n\n' + JSON.stringify(short)); $('layerTestCopy').textContent = 'Copied ✓'; }
        catch (e) { $('layerTestCopy').textContent = 'Could not copy'; }
        setTimeout(() => { $('layerTestCopy').textContent = 'Copy result'; }, 2000);
    }

    function paint() {
        [['layerTestRun', 'layer', 'Layer test'], ['mixTestRun', 'mix', 'Mix test'], ['levelsRun', 'levels', 'Virtual level test'], ['vkMatch', 'match', 'Match the Casio volume']].forEach(([id, kind, label]) => {
            $(id).textContent = running === kind ? 'Stop' : label;
            $(id).disabled = !!running && running !== kind;
        });
        $('layerTestCopy').hidden = !report;
    }
    $('layerTestRun').addEventListener('click', () => run('layer'));
    $('mixTestRun').addEventListener('click', () => run('mix'));
    $('levelsRun').addEventListener('click', () => run('levels'));
    $('vkMatch').addEventListener('click', () => {
        if (!window.pcSynth || !Virtual.power) { $('vkMatchOut').textContent = Virtual.power ? 'The Virtual sound is not ready yet.' : 'Turn Virtual on in the Mixer first.'; return; }
        run('match');
    });
    $('layerTestCopy').addEventListener('click', copy);
    return { get running() { return !!running; }, get report() { return report; } };
})();
