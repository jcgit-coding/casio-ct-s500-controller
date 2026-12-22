// Builds library/offline-bundle.json: { "library/<song>/<file>": "text", ... } plus the trainer data.
// sw.js uses it to open any song without internet. Run it after adding or changing songs:
//   node tools/build-offline-bundle.js [folder to read from]
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), from = path.resolve(process.argv[2] || root);
const out = {};
const add = rel => { out[rel] = fs.readFileSync(path.join(from, rel), 'utf8'); };
for (const top of ['library', 'trainer']) {
    for (const d of fs.readdirSync(path.join(from, top), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
        if (!d.isDirectory()) { if (top === 'trainer' && d.name.endsWith('.json')) add(top + '/' + d.name); continue; }
        for (const f of fs.readdirSync(path.join(from, top, d.name)).sort()) if (/\.(json|txt)$/.test(f)) add(`${top}/${d.name}/${f}`);
    }
}
const file = path.join(root, 'library', 'offline-bundle.json');
fs.writeFileSync(file, JSON.stringify(out));
console.log(Object.keys(out).length + ' files, ' + (fs.statSync(file).size / 1e6).toFixed(1) + ' MB');
