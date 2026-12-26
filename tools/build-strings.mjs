// ======================================================================
//  Builds the STUDIO STRINGS sound of Virtual: sounds/strings.ogg (all the notes in a row) + sounds/strings.pdta (the .sf2
//  tables that say where each note is). The app joins both into an .sf2 (Virtual, builtFile).
//  Source: VSCO 2 Community Edition, Versilian Studios / Sam Gossner, CC0. https://github.com/sgossner/VSCO-2-CE
//  Needs ffmpeg. Use: node tools/build-strings.mjs <folder with the .wav files> <output folder>
//  Files used: Strings/Violin Section/susVib/*_v2.wav, Viola Section/susvib/*_v2_1.wav, Cello Section/susvib/*_v3_1.wav,
//  Solo Contrabass/SusVib/*_v3_rr1.wav (with # written as s).
// ======================================================================
import { spawnSync, execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
const [SRC, OUT] = process.argv.slice(2), SR = 32000, LEN = 5, FADE = 0.4, GAP = 0.15, TARGET = -21; // seconds, dBFS
const PC = { C: 0, Cs: 1, D: 2, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11 };
// Two sections sound on every key, and neighbours always share one: no jump in tone colour. [first key, last key, dB]
const SECTIONS = { BKC: [0, 47, 0], sus: [36, 59, 0], Vio: [48, 84, -2], Vln: [60, 127, 0] };
const db = x => 10 ** (x / 20), rms = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); };

function detune(m, from, to, f0) { // mean pitch over the loop, in cents: vibrato cancels out
    let S = 0, Q = 0;
    for (const h of [1, 2, 3]) for (let c = -60; c <= 60; c += 5) {
        const w = 2 * Math.PI * h * f0 * 2 ** (c / 1200) / SR * 2, cw = Math.cos(w), sw = Math.sin(w);
        let r = 1, q = 0, x = 0, y = 0;
        for (let i = from, n = 0, N = (to - from) / 2; i < to; i += 2, n++) {
            const v = m[i] * Math.sin(Math.PI * n / N) ** 2; x += v * r; y += v * q;
            const t = r * cw - q * sw; q = r * sw + q * cw; r = t;
        }
        S += x * x + y * y; Q += (x * x + y * y) * c;
    }
    return Q / S;
}
async function note(file) {
    const m = file.match(/^(...).*_([A-G]s?)(\d)_/), sec = SECTIONS[m[1]], key = (+m[3] + 2) * 12 + PC[m[2]];
    const { stdout: b } = await promisify(execFile)('ffmpeg', ['-v', 'error', '-i', path.join(SRC, file), '-ac', '2', '-ar', SR, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1e9 });
    const raw = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), n = raw.length / 2;
    let ch = [0, 1].map(k => Float32Array.from({ length: n }, (_, i) => raw[i * 2 + k]));
    const both = () => ch[0].map((v, i) => (v + ch[1][i]) / 2);
    // Start where the bow is already heard: the silence before it would be delay for the player.
    const lvl = i => Math.hypot(rms(ch[0], i, i + 160), rms(ch[1], i, i + 160)), body = Math.hypot(rms(ch[0], SR, 5 * SR), rms(ch[1], SR, 5 * SR));
    let s = 0; while (lvl(s) < body * db(-14)) s += 160;
    s = Math.max(0, s - 160);
    ch = ch.map(c => c.slice(s, s + Math.ceil((LEN + 0.5) * SR)).map((v, i) => i < 256 ? v * i / 256 : v)); // 8 ms in, no click
    // Even out the slow swells of the bow (they would repeat with the loop), not the vibrato.
    const H = 320, W = 25, e = []; for (let i = 0; i + H <= ch[0].length; i += H) e.push(rms(ch[0], i, i + H) ** 2 + rms(ch[1], i, i + H) ** 2);
    const slow = e.map((_, i) => { const w = e.slice(Math.max(0, i - W), i + W + 1); return Math.sqrt(w.reduce((a, x) => a + x, 0) / w.length); });
    const ref = [...slow.slice(60)].sort((a, z) => a - z)[Math.floor((slow.length - 60) / 2)];
    const gain = slow.map((v, i) => 1 + (Math.min(2, Math.max(0.5, (ref / v) ** 0.8)) - 1) * Math.min(1, i / 60)); // the attack stays as played
    ch = ch.map(c => c.map((v, i) => { const x = Math.min(gain.length - 1, i / H), a = Math.floor(x), z = Math.min(gain.length - 1, a + 1); return v * (gain[a] + (gain[z] - gain[a]) * (x - a)); }));
    // Loop: the two places that look most alike, then a long crossfade between them.
    const X = Math.round(FADE * SR), D = 4, mono = both(), low = Float32Array.from({ length: Math.floor(mono.length / D) }, (_, i) => (mono[i * D] + mono[i * D + 1] + mono[i * D + 2] + mono[i * D + 3]) / 4);
    const like = (a, x, y, len) => { let p = 0, q = 0, r = 0; for (let i = 1; i <= len; i++) { const u = a[x - i], v = a[y - i]; p += u * v; q += u * u; r += v * v; } return p / Math.sqrt(q * r + 1e-20); };
    let best = [-1];
    for (let end = LEN - 0.4; end <= LEN + 0.01; end += 0.1) { const y = Math.round(end * SR / D); for (let x = Math.round(1.0 * SR / D); x < 1.8 * SR / D; x++) { const c = like(low, x, y, X / D); if (c > best[0]) best = [c, x * D, y * D]; } }
    let [, ls, le] = best, top = -1, fine = ls;
    for (let x = ls - D; x <= ls + D; x++) { const c = like(mono, x, le, X); if (c > top) { top = c; fine = x; } }
    ls = fine;
    ch = ch.map(c => {
        const rho = Math.max(0, like(c, ls, le, X)), o = c.slice(0, le + 200);
        for (let i = 0; i < X; i++) {
            const t = (i + 0.5) / X, a = Math.cos(t * Math.PI / 2) ** 2, z = 1 - a, k = 1 / Math.sqrt(a * a + z * z + 2 * rho * a * z);
            o[le - X + i] = (c[le - X + i] * a + c[ls - X + i] * z) * k;
        }
        for (let i = 0; i < 200; i++) o[le + i] = c[ls + i]; // the decoder may shift some samples: the loop goes on past its end
        return o;
    });
    const level = Math.sqrt((rms(ch[0], ls, le) ** 2 + rms(ch[1], ls, le) ** 2) / 2), alone = m[1] === 'Vln' && key > 84 ? 3 : m[1] === 'BKC' && key < 36 ? 2 : 0, g = db(TARGET + sec[2] + alone) / level; // where only one section plays
    ch = ch.map(c => c.map(v => v * g));
    const cents = m[1] === 'BKC' ? 0 : detune(both(), ls, ls + 65536, 440 * 2 ** ((key - 69) / 12)); // too low to measure this way; checked in tune
    return { name: file.replace(/\.wav$/, '').replace('_susvib', '').replace('_SusVib', '').replace('_susVib', '').slice(0, 17), sec: m[1], key, ch, ls, le, like: top, cents, peak: Math.max(...ch.map(c => c.reduce((a, v) => Math.max(a, Math.abs(v)), 0))) };
}

const files = fs.readdirSync(SRC).filter(f => f.endsWith('.wav')), notes = []; let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (next < files.length) { const i = next++; notes[i] = await note(files[i]); } }));
notes.sort((a, b) => a.sec.localeCompare(b.sec) || a.key - b.key);
for (const n of notes) console.log(n.name.padEnd(18), n.key, 'loop', (n.ls / SR).toFixed(2), (n.le / SR).toFixed(2), 'alike', n.like.toFixed(2), 'cents', n.cents.toFixed(0), 'peak', (20 * Math.log10(n.peak)).toFixed(1));

const gap = Math.round(GAP * SR); let at = gap;
for (const n of notes) { n.at = at; at += n.ch[0].length + gap; }
const pcm = new Float32Array(at * 2);
for (const n of notes) for (let i = 0; i < n.ch[0].length; i++) { pcm[(n.at + i) * 2] = n.ch[0][i]; pcm[(n.at + i) * 2 + 1] = n.ch[1][i]; }
fs.mkdirSync(OUT, { recursive: true });
const enc = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', SR, '-ac', '2', '-i', '-', '-c:a', 'libvorbis', '-q:a', '6', path.join(OUT, 'strings.ogg')], { input: Buffer.from(pcm.buffer) });
if (enc.status) throw new Error(String(enc.stderr));

// The .sf2 tables. All of the left channel comes first in the samples, then all of the right one.
const rec = (size, list) => { const b = Buffer.alloc(size * list.length); list.forEach((f, i) => f(b.subarray(i * size, (i + 1) * size))); return b; };
const u16 = (...v) => b => v.forEach((x, i) => b.writeUInt16LE(x & 0xffff, i * 2));
const gens = [], bags = [], shdr = []; const bag = mods => bags.push([gens.length, mods]);
bag(0); gens.push([38, 0], [54, 1]); // for every note: 1 s of release (SUS stretches it), looped
for (const sec of Object.keys(SECTIONS)) {
    const list = notes.filter(n => n.sec === sec), [lo, hi] = SECTIONS[sec];
    list.forEach((n, i) => {
        const from = i ? Math.max(lo, Math.floor((list[i - 1].key + n.key) / 2) + 1) : lo, to = i < list.length - 1 ? Math.min(hi, Math.floor((n.key + list[i + 1].key) / 2)) : hi;
        if (from > to) return;
        [-500, 500].forEach((pan, side) => {
            bag(1); gens.push([43, from | to << 8], [17, pan], [53, shdr.length]);
            const o = n.at + side * at, id = shdr.length;
            shdr.push(b => {
                b.write(n.name + (side ? '-R' : '-L'), 'latin1');
                [o, o + n.ch[0].length, o + n.ls, o + n.le, SR].forEach((v, k) => b.writeUInt32LE(v, 20 + k * 4));
                b[40] = n.key; b.writeInt8(-Math.round(n.cents), 41); b.writeUInt16LE(side ? id - 1 : id + 1, 42); b.writeUInt16LE(side ? 2 : 4, 44);
            });
        });
    });
}
bag(1);
const chunk = (id, data) => { const h = Buffer.alloc(8); h.write(id, 'latin1'); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data]); };
const text = (s, ...v) => b => { b.write(s, 'latin1'); v.forEach((x, i) => b.writeUInt16LE(x, 20 + i * 2)); };
const pdta = Buffer.concat([Buffer.from('pdta'),
    chunk('phdr', rec(38, [text('Studio Strings', 0, 30, 0), text('EOP', 0, 0, 1)])),
    chunk('pbag', rec(4, [u16(0, 0), u16(1, 0)])), chunk('pmod', Buffer.alloc(10)), chunk('pgen', rec(4, [u16(41, 0), u16(0, 0)])),
    chunk('inst', rec(22, [text('Studio Strings', 0), text('EOI', bags.length - 1)])),
    chunk('ibag', rec(4, bags.map(b => u16(...b)))),
    chunk('imod', rec(10, [u16(0x0102, 8, -2400, 0, 0), u16(0, 0, 0, 0, 0)])), // played softly, darker: like a bow
    chunk('igen', rec(4, [...gens, [0, 0]].map(g => u16(...g)))),
    chunk('shdr', rec(46, [...shdr, b => b.write('EOS', 'latin1')]))]);
fs.writeFileSync(path.join(OUT, 'strings.pdta'), chunk('LIST', pdta));
console.log(notes.length, 'notes', (at / SR).toFixed(0) + ' s', 'samples', at, 'ogg MB', (fs.statSync(path.join(OUT, 'strings.ogg')).size / 1e6).toFixed(1), 'peak', (20 * Math.log10(Math.max(...notes.map(n => n.peak)))).toFixed(1));
