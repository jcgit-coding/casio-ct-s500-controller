// ======================================================================
//  Builds the HEADROOM PIANO sound of Virtual: sounds/headroom.ogg + sounds/headroom.pdta (see sf-pack.mjs).
//  Source: Headroom Piano by Bengt Nilsson, a Yamaha C3 grand, CC BY 4.0. https://github.com/sfzinstruments/BengtNilsson.HeadroomPiano
//  Its author lets others convert it if it keeps its name. Needs ffmpeg.
//  Use: node tools/build-headroom.mjs <folder with "HEADROOM PIANO LEVELn CLOSE key.flac"> <output folder>
//  Each note is the real recording for some seconds; then a loop that fades at the speed measured in that same note.
// ======================================================================
import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import { pack } from './sf-pack.mjs';
const [SRC, OUT] = process.argv.slice(2), SR = 32000, X = 0.25 * SR;
const LAYERS = [[1, 1, 59, 13.3], [2, 60, 89, 6.2], [3, 90, 105, 3.3], [4, 106, 127, 1.1]]; // recording, velocities, dB: as its author maps them
const KEYS = Array.from({ length: 30 }, (_, i) => 21 + 3 * i), GAIN = 2;
const rms = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); }, dB = v => 20 * Math.log10(v + 1e-9);
const both = (c, from, to) => Math.hypot(rms(c[0], from, to), rms(c[1], from, to)) / Math.SQRT2;

function tuning(x, from, to, f0) { // cents of the strongest match with the first harmonics
    let best = [0, 0];
    for (let c = -40; c <= 40; c++) {
        let p = 0;
        for (const h of f0 > 900 ? [1] : [1, 2]) {
            const w = 2 * Math.PI * h * f0 * 2 ** (c / 1200) / SR, cw = Math.cos(w), sw = Math.sin(w); let r = 1, q = 0, a = 0, b = 0;
            for (let i = from, N = to - from; i < to; i++) { const v = x[i] * Math.sin(Math.PI * (i - from) / N) ** 2; a += v * r; b += v * q; const t = r * cw - q * sw; q = r * sw + q * cw; r = t; }
            p += Math.sqrt(a * a + b * b);
        }
        if (p > best[1]) best = [c, p];
    }
    return best[0];
}
async function note(key, [layer, lo, hi, gain]) {
    const file = path.join(SRC, `HEADROOM PIANO LEVEL${layer} CLOSE ${key}.flac`);
    const { stdout: b } = await promisify(execFile)('ffmpeg', ['-v', 'error', '-i', file, '-ac', '2', '-ar', SR, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1e9 });
    const raw = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    let c = [0, 1].map(k => Float32Array.from({ length: raw.length / 2 }, (_, i) => raw[2 * i + k]));
    const top = raw.reduce((a, v) => Math.max(a, Math.abs(v)), 0); let s = 0; while (Math.max(Math.abs(c[0][s]), Math.abs(c[1][s])) < top * 0.02) s++;
    s = Math.max(0, s - 48); c = c.map(x => x.slice(s).map((v, i) => i < 32 ? v * i / 32 : v));
    // The microphones were very near: neighbouring notes jumped from one side to the other (up to 13 dB). Both sides get the
    // same level, and the part that cancels in mono never weighs more than the rest.
    const [l, r] = c.map(x => rms(x, 0, SR)), m = Math.sqrt(l * r), M = c[0].map((v, i) => (v * m / l + c[1][i] * m / r) / 2), S = c[0].map((v, i) => (v * m / l - c[1][i] * m / r) / 2);
    const width = Math.min(1, 0.8 * rms(M, 0, SR) / rms(S, 0, SR));
    c = [M.map((v, i) => v + width * S[i]), M.map((v, i) => v - width * S[i])];
    const H = 1600, N = c[0].length, env = []; for (let i = 0; i + H <= N; i += H) env.push(dB(both(c, i, i + H))); // 50 ms steps
    const peak = Math.max(...env.slice(0, 10)), floor = Math.min(...env.slice(0, -4));
    // Length kept: until the note has dropped 34 dB, from 1.4 to 4.5 seconds.
    let end = env.findIndex((v, i) => i > 6 && v < peak - 34) * H; if (end <= 0) end = Infinity;
    const L = Math.round(Math.min(4.5 * SR, Math.max(1.4 * SR, end), N - 4000)), hold = Math.round(L * 0.4);
    const pts = env.map((v, i) => [i * H / SR, v]).filter(([t, v]) => t > L / SR * 0.5 && t < L / SR + 5 && v > floor + 6);
    if (pts.length < 8) pts.splice(0, pts.length, ...env.map((v, i) => [i * H / SR, v]).filter(([t]) => t > L / SR * 0.4 && t < L / SR));
    const mt = pts.reduce((a, p) => a + p[0], 0) / pts.length, mv = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const rate = Math.min(30, Math.max(key < 78 ? 1.5 : 4 + (key - 78) / 2, -pts.reduce((a, p) => a + (p[0] - mt) * (p[1] - mv), 0) / pts.reduce((a, p) => a + (p[0] - mt) ** 2, 0))); // dB per second
    // The envelope of the .sf2 will apply that fade from "hold" on, so the recording is raised by the same amount there.
    c = c.map(x => x.map((v, i) => i > hold ? v * 10 ** (rate * (Math.min(i, L + SR / 2) - hold) / SR / 20) : v));
    const like = (p, q) => { let a = 0, d = 0, e = 0; for (const x of c) for (let i = 1; i <= X; i += 5) { const u = x[p - i], v = x[q - i]; a += u * v; d += u * u; e += v * v; } return a / Math.sqrt(d * e + 1e-20); };
    // Inside the loop the level must not move, or it would be heard as a pulse.
    const from = Math.round(L * 0.5), W = 3200, lev = i => both(c, Math.max(0, i - W), Math.min(N, i + W)), ref = lev(L), steps = []; for (let i = 0; i <= L + 800; i += 400) steps.push(i < from - W ? 1 : ref / lev(i));
    c = c.map(x => x.slice(0, L + 400).map((v, i) => { const k = i / 400, a = Math.floor(k), g = steps[a] + (steps[a + 1] - steps[a]) * (k - a); return i < from - W ? v : v * (i < from ? 1 + (g - 1) * (i - from + W) / W : g); }));
    // Coarse search of the best loop start, then sample by sample around the best ones.
    const least = 0.3 * SR, step = key < 60 ? 6 : 2; let best = [-1, 0];
    for (let p = Math.max(from + X, Math.round(L - 1.8 * SR)); p < L - least; p += step) { if (best[0] > 0.998) break; const v = like(p, L); if (v > best[0]) best = [v, p]; }
    for (let p = best[1] - step; p <= best[1] + step; p++) { const v = like(p, L); if (v > best[0]) best = [v, p]; }
    const ls = best[1], le = L, rho = Math.max(0, best[0]);
    c = c.map(x => {
        const o = x.slice(0, le + 200);
        for (let i = 0; i < X; i++) { const t = (i + 0.5) / X, a = Math.cos(t * Math.PI / 2) ** 2, z = 1 - a; o[le - X + i] = (x[le - X + i] * a + x[ls - X + i] * z) / Math.sqrt(a * a + z * z + 2 * rho * a * z); }
        for (let i = 0; i < 200; i++) o[le + i] = x[ls + i];
        return o;
    });
    const cents = tuning(M, Math.round(0.1 * SR), Math.round(Math.min(L, 1.8 * SR)), 440 * 2 ** ((key - 69) / 12)), k = 10 ** (gain / 20) * GAIN;
    return { name: `C3 ${key} ${layer}`, key, layer, vel: [lo, hi], ch: c.map(x => x.map(v => v * k)), ls, le, real: cents, rate, hold, like: best[0], width };
}
const jobs = KEYS.flatMap(k => LAYERS.map(l => [k, l])), notes = []; let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (next < jobs.length) { const i = next++; notes[i] = await note(...jobs[i]); } }));
const tc = s => Math.round(1200 * Math.log2(s));
// A smooth curve along the keyboard (parabola, least squares), and how far each value is from it.
const curve = (set, val) => {
    const at = n => (n.key - 64) / 43, S = k => set.reduce((a, n) => a + at(n) ** k, 0), T = k => set.reduce((a, n, i) => a + val[i] * at(n) ** k, 0);
    const M = [[S(0), S(1), S(2), T(0)], [S(1), S(2), S(3), T(1)], [S(2), S(3), S(4), T(2)]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (j !== i) { const k = M[j][i] / M[i][i]; M[j] = M[j].map((v, c) => v - k * M[i][c]); }
    return n => M.reduce((a, r, i) => a + r[3] / r[i] * at(n) ** i, 0);
};
// Some notes were recorded much softer than their neighbours: each layer follows its curve instead.
for (const [layer] of LAYERS) {
    const set = notes.filter(n => n.layer === layer), lev = set.map(n => dB(both(n.ch, 0, 0.25 * SR))), f = curve(set, lev);
    set.forEach((n, i) => { n.even = Math.max(-9, Math.min(9, f(n) - lev[i])); const top = Math.max(...n.ch.map(x => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0))); n.even = Math.min(n.even, dB(0.97 / top)); n.ch = n.ch.map(x => x.map(v => v * 10 ** (n.even / 20))); });
}
// A piano is tuned a little wide at both ends: that curve stays, up to 10 cents; what each note strays from it is corrected. A slower fade than a real one would only hold the hiss of the last strings.
for (const k of KEYS) { const set = notes.filter(n => n.key === k), mid = set.map(n => n.real).sort((a, b) => a - b); set.forEach(n => { n.mid = (mid[1] + mid[2]) / 2; }); }
const wide = curve(notes, notes.map(n => n.mid));
for (const n of notes) {
    n.cents = Math.round(n.mid - Math.min(10, wide(n)));
    n.zones = [{ keys: [n.key === 21 ? 0 : n.key - 1, n.key === 108 ? 127 : n.key + 1], gens: [[44, n.vel[0] | n.vel[1] << 8], [35, tc(n.hold / SR)], [36, tc(100 / n.rate)], ...(n.key >= 90 ? [[38, tc(4)]] : [])] }]; // the last strings have no damper
    console.log(n.name.padEnd(9), 'length', (n.le / SR).toFixed(1), 'loop', ((n.le - n.ls) / SR).toFixed(2), 'alike', n.like.toFixed(3), 'dB/s', n.rate.toFixed(1), 'cents', n.real, 'fixed', n.cents, 'even', n.even.toFixed(1), 'width', n.width.toFixed(2), 'level', dB(both(n.ch, 0, 0.25 * SR)).toFixed(1));
}
pack({ out: OUT, file: 'headroom', title: 'Headroom Piano', bank: 33, rate: SR, gap: 0.05, notes, gens: [[37, 1000], [38, tc(0.9)], [54, 1]] });
