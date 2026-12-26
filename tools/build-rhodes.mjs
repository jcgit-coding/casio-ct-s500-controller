// ======================================================================
//  Builds the STUDIO RHODES sound of Virtual: sounds/rhodes.ogg + sounds/rhodes.pdta (see sf-pack.mjs).
//  Source: jRhodes3d by Jeff Learman, a 1977 Rhodes Mark I Stage 73, CC BY 4.0. https://github.com/sfzinstruments/jlearman.jRhodes3d
//  Needs ffmpeg. Use: node tools/build-rhodes.mjs <folder with jRhodes3d-mono/*.flac> <output folder>
//  Each note is the real recording for some seconds; then a loop that fades at the speed measured in that same note.
// ======================================================================
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { pack } from './sf-pack.mjs';
const [SRC, OUT] = process.argv.slice(2), SR = 32000, FADE = 0.25, GAP = 0.1, GAIN = 0.62; // GAIN: the loudest note stays under 0 dBFS
const TOP = [127, 111, 95, 72, 47]; // highest velocity of each recording, 1 (loud) to 5 (soft), as its author maps them
const rms = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); }, dB = v => 20 * Math.log10(v + 1e-9);

function tuning(x, from, to, f0) { // cents of the strongest match with the first harmonics
    let best = [0, 0];
    for (let c = -40; c <= 40; c++) {
        let p = 0;
        for (const h of f0 > 900 ? [1] : [1, 2, 3]) {
            const w = 2 * Math.PI * h * f0 * 2 ** (c / 1200) / SR, cw = Math.cos(w), sw = Math.sin(w); let r = 1, q = 0, a = 0, b = 0;
            for (let i = from, N = to - from; i < to; i++) { const v = x[i] * Math.sin(Math.PI * (i - from) / N) ** 2; a += v * r; b += v * q; const t = r * cw - q * sw; q = r * sw + q * cw; r = t; }
            p += Math.sqrt(a * a + b * b);
        }
        if (p > best[1]) best = [c, p];
    }
    return best[0];
}
async function note(file) {
    const m = file.match(/^A_(\d+)__(.+)_(\d)\.flac$/), key = +m[1], layer = +m[3];
    const { stdout: b } = await promisify(execFile)('ffmpeg', ['-v', 'error', '-i', path.join(SRC, file), '-ac', '1', '-ar', SR, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1e9 });
    let x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const top = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0); let s = 0; while (Math.abs(x[s]) < top * 0.02) s++;
    s = Math.max(0, s - 64); x = x.slice(s).map((v, i) => (i < 32 ? v * i / 32 : v) * GAIN);
    const H = 1600, env = []; for (let i = 0; i + H <= x.length; i += H) env.push(dB(rms(x, i, i + H))); // 50 ms steps
    const peak = Math.max(...env.slice(0, 10));
    // Length kept: until the note has dropped 26 dB, from 1.6 to 5 seconds.
    let end = env.findIndex((v, i) => i > 10 && v < peak - 26) * H; if (end <= 0) end = Infinity;
    const L = Math.round(Math.min(5 * SR, Math.max(1.6 * SR, end), x.length - 4000)), hold = Math.round(L * 0.3);
    // Speed of the fade after that point: a line through the next 5 seconds, while they are well above the noise.
    const pts = env.map((v, i) => [i * H / SR, v]).filter(([t, v]) => t > L / SR * 0.6 && t < L / SR + 5 && v > Math.min(...env) + 9 && v > peak - 55);
    const mt = pts.reduce((a, p) => a + p[0], 0) / pts.length, mv = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const rate = Math.max(1, -pts.reduce((a, p) => a + (p[0] - mt) * (p[1] - mv), 0) / pts.reduce((a, p) => a + (p[0] - mt) ** 2, 0)); // dB per second
    // The envelope of the .sf2 will apply that fade from "hold" on, so the recording is raised by the same amount there.
    x = x.map((v, i) => i > hold ? v * 10 ** (rate * (Math.min(i, L + SR / 2) - hold) / SR / 20) : v);
    const X = Math.round(FADE * SR), like = (p, q) => { let a = 0, c = 0, d = 0; for (let i = 1; i <= X; i += 2) { const u = x[p - i], v = x[q - i]; a += u * v; c += u * u; d += v * v; } return a / Math.sqrt(c * d + 1e-20); };
    // Inside the loop the level must not move, or it would be heard as a pulse.
    const from = Math.round(L * 0.5), W = 3200, lev = i => rms(x, Math.max(0, i - W), Math.min(x.length, i + W)), ref = lev(L), steps = []; for (let i = 0; i <= L + 800; i += 400) steps.push(i < from - W ? 1 : ref / lev(i));
    x = x.slice(0, L + 400).map((v, i) => { const k = i / 400, a = Math.floor(k), g = steps[a] + (steps[a + 1] - steps[a]) * (k - a); return i < from - W ? v : v * (i < from ? 1 + (g - 1) * (i - from + W) / W : g); });
    let best = [-1, 0]; const least = (L > 1.8 * SR ? 0.5 : 0.15) * SR;
    for (let p = Math.max(from + X, L - 2 * SR); p < L - least; p++) { if (best[0] > 0.9995) break; const c = like(p, L); if (c > best[0]) best = [c, p]; }
    const ls = best[1], le = L, rho = Math.max(0, best[0]), o = x.slice(0, le + 200);
    for (let i = 0; i < X; i++) { const t = (i + 0.5) / X, a = Math.cos(t * Math.PI / 2) ** 2, z = 1 - a; o[le - X + i] = (x[le - X + i] * a + x[ls - X + i] * z) / Math.sqrt(a * a + z * z + 2 * rho * a * z); }
    for (let i = 0; i < 200; i++) o[le + i] = x[ls + i];
    const f0 = 440 * 2 ** ((key - 69) / 12), cents = tuning(o, Math.max(Math.round(le * 0.3), le - 3.5 * SR), le, f0);
    return { name: `Rhodes ${key} ${layer}`, key, layer, ch: [o], ls, le, cents, rate, hold, like: best[0] };
}
const files = fs.readdirSync(SRC).filter(f => f.endsWith('.flac')), notes = []; let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (next < files.length) { const i = next++; notes[i] = await note(files[i]); } }));
notes.sort((a, b) => a.key - b.key || a.layer - b.layer);
const keys = [...new Set(notes.map(n => n.key))], tc = s => Math.round(1200 * Math.log2(s));
// Some tines of that Rhodes were much louder than their neighbours: each layer follows a smooth curve along the keyboard instead.
for (let layer = 1; layer <= 5; layer++) {
    const set = notes.filter(n => n.layer === layer), at = n => (n.key - 62) / 34, lev = set.map(n => dB(rms(n.ch[0], 0, 0.4 * SR)));
    const S = k => set.reduce((a, n) => a + at(n) ** k, 0), T = k => set.reduce((a, n, i) => a + lev[i] * at(n) ** k, 0); // parabola, least squares
    const M = [[S(0), S(1), S(2), T(0)], [S(1), S(2), S(3), T(1)], [S(2), S(3), S(4), T(2)]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (j !== i) { const k = M[j][i] / M[i][i]; M[j] = M[j].map((v, c) => v - k * M[i][c]); }
    const c = M.map((r, i) => r[3] / r[i]);
    // The hardest hits (layer 1) were recorded softer than the next ones: 2.5 dB more.
    set.forEach((n, i) => { n.even = Math.max(-6, Math.min(6, c[0] + c[1] * at(n) + c[2] * at(n) ** 2 - lev[i])) + (layer === 1 ? 2.5 : 0); n.ch = n.ch.map(x => x.map(v => v * 10 ** (n.even / 20))); });
}
for (const n of notes) {
    const i = keys.indexOf(n.key), lo = i ? Math.floor((keys[i - 1] + n.key) / 2) + 1 : 0, hi = i < keys.length - 1 ? Math.floor((n.key + keys[i + 1]) / 2) : 127;
    const softer = notes.some(x => x.key === n.key && x.layer > n.layer), louder = notes.filter(x => x.key === n.key && x.layer < n.layer).at(-1); // a missing layer: the next softer one takes its place
    n.zones = [{ keys: [lo, hi], gens: [[44, (softer ? TOP[n.layer] + 1 : 0) | (louder ? TOP[louder.layer] : 127) << 8], [35, tc(n.hold / SR)], [36, tc(100 / n.rate)]] }];
    console.log(n.name.padEnd(13), 'length', (n.le / SR).toFixed(1), 'loop', ((n.le - n.ls) / SR).toFixed(2), 'alike', n.like.toFixed(3), 'fade dB/s', n.rate.toFixed(1), 'cents', n.cents, 'evened dB', n.even.toFixed(1), 'velocity', (n.zones[0].gens[0][1] & 255) + '-' + (n.zones[0].gens[0][1] >> 8));
}
pack({ out: OUT, file: 'rhodes', title: 'Studio Rhodes', bank: 31, rate: SR, gap: GAP, notes, gens: [[37, 1000], [38, tc(0.8)], [54, 1]] }); // fades to nothing, 0.8 s of release, looped
