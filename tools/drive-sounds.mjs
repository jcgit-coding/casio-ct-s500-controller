// ======================================================================
//  Writes sounds/drive.json: the list of .sf2 files of the public Drive folder "Virtual Sounds", so the app can offer the
//  ones a device does not have. Run it after adding files there (once Drive has uploaded them), then commit the list.
//  Use: node tools/drive-sounds.mjs
//  "level" makes a file as loud as the Virtual piano (default 80). It comes from drive-levels.json, measured with a chord.
// ======================================================================
import fs from 'fs';
const FOLDER = '1tqPlaWv5NEmuMop0cL3eTfbyYLco4HwM', OUT = new URL('../sounds/drive.json', import.meta.url);
const LEVELS = JSON.parse(fs.readFileSync(new URL('drive-levels.json', import.meta.url), 'utf8'));
const html = await (await fetch('https://drive.google.com/embeddedfolderview?id=' + FOLDER)).text();
const text = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const files = [...html.matchAll(/id="entry-([\w-]{20,})"[\s\S]*?flip-entry-title">([^<]*)</g)].map(m => ({ id: m[1], name: text(m[2]) })).filter(f => /\.sf2$/i.test(f.name));
const list = []; let next = 0;
await Promise.all([1, 2, 3, 4].map(async () => {
    while (next < files.length) {
        const f = files[next++], res = await fetch('https://drive.usercontent.google.com/download?export=download&confirm=t&id=' + f.id, { headers: { Range: 'bytes=0-11' } });
        const size = +(res.headers.get('content-range') || '').split('/')[1], head = Buffer.from(await res.arrayBuffer()).toString('latin1');
        if (!size || !head.startsWith('RIFF')) { console.log('SKIPPED, not readable yet:', f.name, res.status); continue; }
        const level = LEVELS[f.name.replace(/\.sf2$/i, '')];
        list.push({ ...f, size, ...(level && { level }) });
    }
}));
list.sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(OUT, '[\n' + list.map(x => ' ' + JSON.stringify(x)).join(',\n') + '\n]\n');
console.log(list.length + ' sounds, ' + (list.reduce((a, x) => a + x.size, 0) / 1e9).toFixed(2) + ' GB');
