// ======================================================================
//  Builds the STUDIO PIPE ORGAN sound of Virtual: sounds/organ.ogg + sounds/organ.pdta (see sf-pack.mjs).
//  Source: the pipe organ of VCSL (Versilian Community Sample Library), recorded by Simon Dalzell (Ivy Audio), CC0.
//  https://github.com/sgossner/VCSL  Aerophones/Edge-blown Aerophones/Pipe Organ/Loud/*.wav (saved as Loud__<name>, # as s).
//  Needs ffmpeg. Use: node tools/build-organ.mjs <folder with the .wav files> <output folder>
//  The files are named one octave low: C1 is the lowest key of the organ, MIDI note 36.
// ======================================================================
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { pack } from './sf-pack.mjs';
const [SRC, OUT] = process.argv.slice(2), SR = 32000, LEN = 7.5, FADE = 0.5, TARGET = -24; // seconds, dBFS in the middle of the keyboard
const PC = { C: 0, Ds: 3, Fs: 6, A: 9 }, dB = v => 20 * Math.log10(v + 1e-9);
const rms = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); };

function tuning(x, from, to, f0) { // cents of the strongest match with the octaves (the fifths and thirds of a mixture are tuned pure)
    let best = [0, -1];
    for (let c = -30; c <= 30; c++) {
        let p = 0;
        for (const h of f0 > 900 ? [1, 2] : [1, 2, 4]) {
            const w = 2 * Math.PI * h * f0 * 2 ** (c / 1200) / SR, cw = Math.cos(w), sw = Math.sin(w); let r = 1, q = 0, a = 0, b = 0;
            for (let i = from, N = to - from; i < to; i++) { const v = x[i] * Math.sin(Math.PI * (i - from) / N) ** 2; a += v * r; b += v * q; const t = r * cw - q * sw; q = r * sw + q * cw; r = t; }
            p += Math.sqrt(a * a + b * b);
        }
        if (p > best[1]) best = [c, p];
    }
    return best[0];
}
async function note(file) {
    const m = file.match(/_([A-F]s?)(\d)\.wav$/), key = (+m[2] + 2) * 12 + PC[m[1]];
    const { stdout: b } = await promisify(execFile)('ffmpeg', ['-v', 'error', '-i', path.join(SRC, file), '-af', 'highpass=f=30', '-ac', '2', '-ar', SR, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1e9 });
    const raw = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), n = raw.length / 2;
    let ch = [0, 1].map(k => Float32Array.from({ length: n }, (_, i) => raw[i * 2 + k]));
    // Start where the pipes are already heard.
    const lvl = i => Math.hypot(rms(ch[0], i, i + 160), rms(ch[1], i, i + 160)), body = Math.hypot(rms(ch[0], SR, 6 * SR), rms(ch[1], SR, 6 * SR));
    let s = 0; while (lvl(s) < body * 0.12) s += 80;
    s = Math.max(0, s - 160);
    ch = ch.map(c => c.slice(s, s + Math.ceil((LEN + 0.5) * SR)).map((v, i) => i < 160 ? v * i / 160 : v));
    // Loop: the two places that look most alike, then a crossfade between them.
    const X = Math.round(FADE * SR), D = 4, mono = ch[0].map((v, i) => (v + ch[1][i]) / 2), low = Float32Array.from({ length: Math.floor(mono.length / D) }, (_, i) => (mono[i * D] + mono[i * D + 1] + mono[i * D + 2] + mono[i * D + 3]) / 4);
    const like = (a, x, y, len, step = 1) => { let p = 0, q = 0, r = 0; for (let i = 1; i <= len; i += step) { const u = a[x - i], v = a[y - i]; p += u * v; q += u * u; r += v * v; } return p / Math.sqrt(q * r + 1e-20); };
    let best = [-1];
    for (let end = LEN - 1; end <= LEN + 0.01; end += 0.25) { const y = Math.round(end * SR / D); for (let x = Math.round(0.9 * SR / D); x < 3 * SR / D; x++) { const c = like(low, x, y, X / D, 3); if (c > best[0]) best = [c, x * D, y * D]; } }
    let [, ls, le] = best, top = -1, fine = ls;
    for (let x = ls - 2 * D; x <= ls + 2 * D; x++) { const c = like(mono, x, le, X); if (c > top) { top = c; fine = x; } }
    ls = fine;
    ch = ch.map(c => {
        const rho = Math.max(0, like(c, ls, le, X)), o = c.slice(0, le + 200);
        for (let i = 0; i < X; i++) { const t = (i + 0.5) / X, a = Math.cos(t * Math.PI / 2) ** 2, z = 1 - a; o[le - X + i] = (c[le - X + i] * a + c[ls - X + i] * z) / Math.sqrt(a * a + z * z + 2 * rho * a * z); }
        for (let i = 0; i < 200; i++) o[le + i] = c[ls + i]; // the decoder may shift some samples: the loop goes on past its end
        return o;
    });
    const level = dB(Math.sqrt((rms(ch[0], ls, le) ** 2 + rms(ch[1], ls, le) ** 2) / 2)), cents = tuning(ch[0].map((v, i) => v + ch[1][i]), SR, 5 * SR, 440 * 2 ** ((key - 69) / 12));
    return { name: 'Organ ' + key, key, ch, ls, le, like: top, level, cents, start: s / SR };
}
const files = fs.readdirSync(SRC).filter(f => /^Loud__.*\.wav$/.test(f)), notes = []; let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (next < files.length) { const i = next++; notes[i] = await note(files[i]); } }));
notes.sort((a, b) => a.key - b.key);
// Levels follow a straight line along the keyboard, half as steep as recorded: the melody is not left behind the low notes.
const N = notes.length, mk = notes.reduce((a, n) => a + n.key, 0) / N, ml = notes.reduce((a, n) => a + n.level, 0) / N;
const slope = notes.reduce((a, n) => a + (n.key - mk) * (n.level - ml), 0) / notes.reduce((a, n) => a + (n.key - mk) ** 2, 0) / 2;
notes.forEach((n, i) => {
    const g = TARGET + slope * (n.key - mk) - n.level; n.ch = n.ch.map(c => c.map(v => v * 10 ** (g / 20)));
    const lo = i ? Math.floor((notes[i - 1].key + n.key) / 2) + 1 : 0, hi = i < N - 1 ? Math.floor((n.key + notes[i + 1].key) / 2) : 127;
    n.zones = [{ keys: [lo, hi], gens: [] }];
    console.log(n.name.padEnd(9), 'cut', n.start.toFixed(2), 'loop', (n.ls / SR).toFixed(2), (n.le / SR).toFixed(2), 'alike', n.like.toFixed(3), 'cents', n.cents, 'gain', g.toFixed(1), 'peak', dB(Math.max(...n.ch.map(c => c.reduce((a, v) => Math.max(a, Math.abs(v)), 0)))).toFixed(1));
});
pack({ out: OUT, file: 'organ', title: 'Studio Pipe Organ', bank: 32, rate: SR, gap: 0.15, notes,
    gens: [[38, 700], [54, 1]], // 1.5 s of release to silence, like the room of the recording; looped
    mods: [[0x0502, 48, 240, 0, 0]] }); // an organ hardly answers to how hard the key is hit: a quarter of the usual
