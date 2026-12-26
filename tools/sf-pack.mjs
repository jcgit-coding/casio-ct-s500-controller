// Writes <file>.ogg (all the recordings in a row) and <file>.pdta (the .sf2 tables that say where each one is). Virtual joins them.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
// notes: { name, key (root), ch: [Float32Array, ...], ls, le (loop, in samples), cents, zones: [{ keys: [lo, hi], gens: [[id, value], ...] }] }
export function pack({ out, file, title, bank, rate, gap, notes, gens: common, mods = [] }) {
    const n = notes[0].ch.length, g = Math.round(gap * rate); let at = g;
    for (const x of notes) { x.at = at; at += x.ch[0].length + g; }
    const pcm = new Float32Array(at * n);
    for (const x of notes) x.ch.forEach((c, k) => c.forEach((v, i) => { pcm[(x.at + i) * n + k] = v; }));
    fs.mkdirSync(out, { recursive: true });
    const enc = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', rate, '-ac', n, '-i', '-', '-c:a', 'libvorbis', '-q:a', '6', path.join(out, file + '.ogg')], { input: Buffer.from(pcm.buffer) });
    if (enc.status) throw new Error(String(enc.stderr));

    // All of the left channel comes first in the samples, then all of the right one.
    const rec = (size, list) => { const b = Buffer.alloc(size * list.length); list.forEach((f, i) => f(b.subarray(i * size, (i + 1) * size))); return b; };
    const u16 = (...v) => b => v.forEach((x, i) => b.writeUInt16LE(x & 0xffff, i * 2));
    const gens = [...common], bags = [[0, 0]], shdr = [];
    for (const x of notes) for (const z of x.zones) x.ch.forEach((c, side) => {
        const pan = n === 2 ? [[17, side ? 500 : -500]] : [], order = z.gens.filter(e => e[0] === 44), rest = z.gens.filter(e => e[0] !== 44);
        bags.push([gens.length, mods.length]); gens.push([43, z.keys[0] | z.keys[1] << 8], ...order, ...pan, ...rest, [53, shdr.length]);
        const o = x.at + side * at, id = shdr.length;
        shdr.push(b => {
            b.write(x.name + (n === 2 ? side ? '-R' : '-L' : ''), 'latin1');
            [o, o + c.length, o + x.ls, o + x.le, rate].forEach((v, k) => b.writeUInt32LE(v, 20 + k * 4));
            b[40] = x.key; b.writeInt8(-Math.round(x.cents), 41); b.writeUInt16LE(n === 2 ? side ? id - 1 : id + 1 : 0, 42); b.writeUInt16LE(n === 2 ? side ? 2 : 4 : 1, 44);
        });
    });
    bags.push([gens.length, mods.length]);
    const chunk = (id, data) => { const h = Buffer.alloc(8); h.write(id, 'latin1'); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data]); };
    const text = (s, ...v) => b => { b.write(s, 'latin1'); v.forEach((x, i) => b.writeUInt16LE(x, 20 + i * 2)); };
    fs.writeFileSync(path.join(out, file + '.pdta'), chunk('LIST', Buffer.concat([Buffer.from('pdta'),
        chunk('phdr', rec(38, [text(title, 0, bank, 0), text('EOP', 0, 0, 1)])),
        chunk('pbag', rec(4, [u16(0, 0), u16(1, 0)])), chunk('pmod', Buffer.alloc(10)), chunk('pgen', rec(4, [u16(41, 0), u16(0, 0)])),
        chunk('inst', rec(22, [text(title, 0), text('EOI', bags.length - 1)])),
        chunk('ibag', rec(4, bags.map(b => u16(...b)))),
        chunk('imod', rec(10, [...mods, [0, 0, 0, 0, 0]].map(m => u16(...m)))),
        chunk('igen', rec(4, [...gens, [0, 0]].map(x => u16(...x)))),
        chunk('shdr', rec(46, [...shdr, b => b.write('EOS', 'latin1')]))])));
    const peak = Math.max(...notes.map(x => Math.max(...x.ch.map(c => c.reduce((a, v) => Math.max(a, Math.abs(v)), 0)))));
    console.log(notes.length, 'recordings', (at / rate).toFixed(0) + ' s', 'LENGTH', at, 'ogg MB', (fs.statSync(path.join(out, file + '.ogg')).size / 1e6).toFixed(1), 'peak', (20 * Math.log10(peak)).toFixed(1));
}
