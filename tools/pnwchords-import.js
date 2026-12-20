#!/usr/bin/env node
/**
 * pnwchords-import.js — importa de pnwchords.com las canciones de un artista
 * que aún no están en library/.
 *
 * Uso: node tools/pnwchords-import.js hillsong|bethel-music [--max N] [--delay ms] [--dry-run]
 *
 * No sobrescribe nada: salta las canciones cuyo título ya existe para esa familia de artista.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { decodeEntities, slugify, detectKey, isChordLine } = require('./lacuerda-parse');

const LIB = path.resolve(__dirname, '..', 'library');
const INDEX = path.join(LIB, 'index.json');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? +args[i + 1] : def; };
const listing = args[0];
const MAX = opt('--max', Infinity);
const DELAY = opt('--delay', 900);
const DRY = args.includes('--dry-run');

// Sufijo de la URL → artista en la biblioteca
const ARTISTS = {
    'hillsong': {
        family: /^hillsong/,
        suffixes: [['-hillsong-young-and-free', 'Hillsong Young & Free'], ['-hillsong-united', 'Hillsong United'], ['-hillsong-worship', 'Hillsong Worship'], ['-hillsong', 'Hillsong']],
    },
    'bethel-music': { family: /^bethel/, suffixes: [['-bethel-music', 'Bethel Music']] },
};

const norm = s => slugify(s).replace(/_/g, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    // 403/429: el sitio no quiere más peticiones; se detiene, no se insiste
    if (res.status === 403 || res.status === 429) throw Object.assign(new Error(`HTTP ${res.status}`), { stop: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
}

const text = html => decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/\r/g, '').replace(/\u00a0/g, ' ');

async function main() {
    const artist = ARTISTS[listing];
    if (!artist) throw new Error('Artista: ' + Object.keys(ARTISTS).join(' | '));

    const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
    const have = new Set(index.filter(s => artist.family.test(s.id)).map(s => norm(s.title)));

    const page = await get(`https://pnwchords.com/artiste/${listing}/`);
    const urls = [...new Set([...page.matchAll(/href="(https:\/\/pnwchords\.com\/[a-z0-9-]+\/)"/g)].map(m => m[1]))];
    const todo = [];
    for (const url of urls) {
        const slug = url.split('/').filter(Boolean).pop();
        const hit = artist.suffixes.find(([suf]) => slug.endsWith(suf));
        if (hit && !have.has(norm(slug.slice(0, -hit[0].length).replace(/-/g, ' ')))) todo.push({ url, name: hit[1] });
    }
    console.log(`${listing}: ${todo.length} candidatas`);

    let saved = 0, skipped = 0;
    for (const { url, name } of todo.slice(0, MAX)) {
        await sleep(DELAY);
        try {
            const html = await get(url);
            const h1 = html.match(/<h1[^>]*entry-title[^>]*>([\s\S]*?)<\/h1>/);
            const pre = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/);
            if (!h1 || !pre) { console.log('  sin acordes:', url); skipped++; continue; }

            const title = text(h1[1]).split(/\s+[–—-]\s+/)[0].trim();
            const chart = text(pre[1]).replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '') + '\n';
            const id = `${slugify(name)}_${slugify(title)}`;
            if (chart.split('\n').filter(l => isChordLine(l)).length < 3 || have.has(norm(title)) || fs.existsSync(path.join(LIB, id))) {
                console.log('  saltada:', title); skipped++; continue;
            }
            const key = detectKey(chart) || 'C';
            console.log(`  ${title} | ${name} | ${key} | ${chart.split('\n').length} líneas`);
            have.add(norm(title));
            saved++;
            if (DRY) continue;

            const meta = { id, title, artist: name, genre: 'Worship', original_key: key,
                versions: [{ file: 'chords_v1_pnwchords.txt', source: url, type: 'R' }] };
            fs.mkdirSync(path.join(LIB, id));
            fs.writeFileSync(path.join(LIB, id, 'chords_v1_pnwchords.txt'), chart);
            fs.writeFileSync(path.join(LIB, id, 'meta.json'), JSON.stringify(meta, null, 2));
            index.push({ id, title, artist: name, genre: 'Worship', original_key: key });
            // index.json se guarda por canción para no dejar carpetas huérfanas si se corta
            fs.writeFileSync(INDEX, JSON.stringify(index, null, 2));
        } catch (e) {
            console.log('  error:', url, e.message);
            if (e.stop) break;
            skipped++;
        }
    }
    console.log(`${listing}: ${saved} guardadas, ${skipped} saltadas`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
