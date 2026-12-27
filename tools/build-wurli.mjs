// ======================================================================
//  Builds the STUDIO WURLITZER sound of Virtual: sounds/wurli.ogg + sounds/wurli.pdta (see sf-pack.mjs).
//  Source: Wurlitzer EP200 by Greg Sullivan, CC BY 3.0. https://github.com/sfzinstruments/GregSullivan.E-Pianos
//  Needs ffmpeg. Use: node tools/build-wurli.mjs <folder with the .flac files and "Wurlitzer EP200.sfz"> <output folder>
//  Keys, velocities, volumes, tuning and loops are its author's; the fade during the loop is measured in each note.
// ======================================================================
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { pack } from './sf-pack.mjs';
const [SRC, OUT] = process.argv.slice(2), SR = 32000, dB = v => 20 * Math.log10(v + 1e-9), tc = s => Math.round(1200 * Math.log2(s));
const rms = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); };
const zones = new Map(); let vel;
for (const line of fs.readFileSync(path.join(SRC, 'Wurlitzer EP200.sfz'), 'utf8').split(/\r?\n/)) {
    const g = k => line.match(new RegExp(`\\b${k}=(\\S+)`))?.[1];
    if (g('lovel')) vel = [+g('lovel')]; if (g('hivel')) vel[1] = +g('hivel');
    if (!line.startsWith('<region>')) continue;
    const f = g('sample').replace('$EXT', 'flac'), z = zones.get(f) || { key: +g('pitch_keycenter'), volume: +g('volume'), tune: +(g('tune') || 0), at: [] };
    z.at.push([[+g('lokey') === 33 ? 0 : +g('lokey'), +g('hikey') === 96 ? 127 : +g('hikey')], [vel[0] === 1 ? 0 : vel[0], vel[1]]]); zones.set(f, z);
}
const notes = [];
for (const [f, z] of zones) {
    const raw = fs.readFileSync(path.join(SRC, f)), i = raw.indexOf('smpl') + 8, from = raw.readUInt32LE(i + 44), size = raw.readUInt32LE(i + 48) - from + 1;
    // The loop must be a whole number of samples at 32 kHz: the note is read at the nearest speed that gives it (under 2 cents, corrected below).
    let r = 44100; const off = v => Math.abs(size * SR / v - Math.round(size * SR / v)); for (let v = 44055; v <= 44145; v++) if (off(v) < off(r) - 1e-3) r = v;
    const d = spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(SRC, f), '-af', `asetrate=${r},aresample=${SR}:filter_size=64`, '-ac', '1', '-f', 'f32le', '-'], { maxBuffer: 1e9 });
    let x = new Float32Array(d.stdout.buffer.slice(d.stdout.byteOffset, d.stdout.byteOffset + d.stdout.length));
    const ls = Math.round(from * SR / r), le = ls + Math.round(size * SR / r), gain = 10 ** ((z.volume + 3) / 20);
    const H = 1600, env = []; for (let k = 0; k + H <= le; k += H) env.push([k / SR, dB(rms(x, k, k + H))]);
    const pts = env.slice(Math.floor(env.length * 0.45)), mt = pts.reduce((a, p) => a + p[0], 0) / pts.length, mv = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const rate = Math.min(40, Math.max(2, -pts.reduce((a, p) => a + (p[0] - mt) * (p[1] - mv), 0) / pts.reduce((a, p) => a + (p[0] - mt) ** 2, 0)));
    const jump = rms(x.slice(ls, ls + 60).map((v, k) => v - (x[le + k] ?? v)), 0, Math.min(60, x.length - le)) / rms(x, ls, le);
    const o = new Float32Array(le + 200); o.set(x.subarray(0, le)); for (let k = 0; k < 200; k++) o[le + k] = x[ls + k % (le - ls)];
    const cents = -z.tune + 1200 * Math.log2(r / 44100) - 3; // its author left the whole piano 3 cents low
    notes.push({ name: f.replace('.flac', ''), key: z.key, ch: [o.map(v => v * gain)], ls, le, cents, zones: z.at.map(([keys, v]) => ({ keys, gens: [[44, v[0] | v[1] << 8], [35, tc(ls / SR)], [36, tc(100 / rate)]] })) });
    console.log(f.padEnd(11), 'length', (le / SR).toFixed(1), 'loop ms', ((le - ls) / SR * 1000).toFixed(0), 'speed', r, 'after the loop', x.length - le, 'jump', jump.toFixed(3), 'dB/s', rate.toFixed(1), 'cents', cents.toFixed(1), JSON.stringify(z.at));
}
notes.sort((a, b) => a.key - b.key);
pack({ out: OUT, file: 'wurli', title: 'Studio Wurlitzer', bank: 34, rate: SR, gap: 0.05, notes, gens: [[37, 1000], [38, tc(0.6)], [54, 1]] }); // fades to nothing, looped
