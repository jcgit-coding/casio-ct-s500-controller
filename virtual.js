// ======================================================================
//  VIRTUAL VIEW (v370): 61-key keyboard with layers, split, touch velocity and chord display.
//  Tones, volumes and EQ are the Mixer's. Virtual is also a sound engine: its sounds are in the Mixer list (ids over
//  1000) and any layer can use one; that layer then sounds on this device and stays silent on the Casio.
//  The key you press is sent as it is: the Casio applies OCTAVE/TRANSPOSE itself (RPN) and Virtual's own sound gets
//  the same shift here.
//  Sustain here never sends CC64: note-offs are held back, so the player's pedal is not touched. It also holds the Virtual
//  sounds played on the Casio.
// ======================================================================
// 128 GM instruments organised by category for the instrument picker
const GM_INSTRUMENTS = [
    { name: 'Piano', programs: [
        [0,'Grand Piano'],[1,'Bright Piano'],[2,'Electric Grand'],[3,'Honky-tonk'],
        [4,'Electric Piano 1'],[5,'Electric Piano 2'],[6,'Harpsichord'],[7,'Clavinet'] ]},
    { name: 'Chrom. Percussion', programs: [
        [8,'Celesta'],[9,'Glockenspiel'],[10,'Music Box'],[11,'Vibraphone'],
        [12,'Marimba'],[13,'Xylophone'],[14,'Tubular Bells'],[15,'Dulcimer'] ]},
    { name: 'Organ', programs: [
        [16,'Drawbar Organ'],[17,'Percussive Organ'],[18,'Rock Organ'],[19,'Church Organ'],
        [20,'Reed Organ'],[21,'Accordion'],[22,'Harmonica'],[23,'Tango Accordion'] ]},
    { name: 'Guitar', programs: [
        [24,'Nylon Guitar'],[25,'Steel Guitar'],[26,'Jazz Guitar'],[27,'Clean Guitar'],
        [28,'Muted Guitar'],[29,'Overdriven'],[30,'Distortion'],[31,'Guitar Harmonics'] ]},
    { name: 'Bass', programs: [
        [32,'Acoustic Bass'],[33,'Elec. Bass Finger'],[34,'Elec. Bass Pick'],[35,'Fretless Bass'],
        [36,'Slap Bass 1'],[37,'Slap Bass 2'],[38,'Synth Bass 1'],[39,'Synth Bass 2'] ]},
    { name: 'Strings', programs: [
        [40,'Violin'],[41,'Viola'],[42,'Cello'],[43,'Contrabass'],
        [44,'Tremolo Strings'],[45,'Pizzicato Strings'],[46,'Harp'],[47,'Timpani'] ]},
    { name: 'Ensemble', programs: [
        [48,'String Ensemble 1'],[49,'String Ensemble 2'],[50,'Synth Strings 1'],[51,'Synth Strings 2'],
        [52,'Choir Aahs'],[53,'Voice Oohs'],[54,'Synth Voice'],[55,'Orchestra Hit'] ]},
    { name: 'Brass', programs: [
        [56,'Trumpet'],[57,'Trombone'],[58,'Tuba'],[59,'Muted Trumpet'],
        [60,'French Horn'],[61,'Brass Section'],[62,'Synth Brass 1'],[63,'Synth Brass 2'] ]},
    { name: 'Reed', programs: [
        [64,'Soprano Sax'],[65,'Alto Sax'],[66,'Tenor Sax'],[67,'Baritone Sax'],
        [68,'Oboe'],[69,'English Horn'],[70,'Bassoon'],[71,'Clarinet'] ]},
    { name: 'Pipe', programs: [
        [72,'Piccolo'],[73,'Flute'],[74,'Recorder'],[75,'Pan Flute'],
        [76,'Blown Bottle'],[77,'Shakuhachi'],[78,'Whistle'],[79,'Ocarina'] ]},
    { name: 'Synth Lead', programs: [
        [80,'Lead Square'],[81,'Lead Sawtooth'],[82,'Lead Calliope'],[83,'Lead Chiff'],
        [84,'Lead Charang'],[85,'Lead Voice'],[86,'Lead Fifths'],[87,'Lead Bass+Lead'] ]},
    { name: 'Synth Pad', programs: [
        [88,'Pad New Age'],[89,'Pad Warm'],[90,'Pad Polysynth'],[91,'Pad Choir'],
        [92,'Pad Bowed'],[93,'Pad Metallic'],[94,'Pad Halo'],[95,'Pad Sweep'] ]},
    { name: 'Synth FX', programs: [
        [96,'FX Rain'],[97,'FX Soundtrack'],[98,'FX Crystal'],[99,'FX Atmosphere'],
        [100,'FX Brightness'],[101,'FX Goblins'],[102,'FX Echoes'],[103,'FX Sci-fi'] ]},
    { name: 'Ethnic', programs: [
        [104,'Sitar'],[105,'Banjo'],[106,'Shamisen'],[107,'Koto'],
        [108,'Kalimba'],[109,'Bag Pipe'],[110,'Fiddle'],[111,'Shanai'] ]},
    { name: 'Percussive', programs: [
        [112,'Tinkle Bell'],[113,'Agogo'],[114,'Steel Drums'],[115,'Woodblock'],
        [116,'Taiko'],[117,'Melodic Tom'],[118,'Synth Drum'],[119,'Rev. Cymbal'] ]},
    { name: 'Effects', programs: [
        [120,'Guitar Noise'],[121,'Breath Noise'],[122,'Seashore'],[123,'Bird Tweet'],
        [124,'Telephone'],[125,'Helicopter'],[126,'Applause'],[127,'Gunshot'] ]},
];

const Virtual = (() => {
    const PARTS = ['U1', 'U2', 'L'];
    const $ = id => document.getElementById(id);
    const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const isBlack = m => [1, 3, 6, 8, 10].includes(m % 12);
    const name = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);
    const LOW = 36, HIGH = 96; // C2..C7, like the CT-S500
    const WHITES = []; for (let m = LOW; m <= HIGH; m++) if (!isBlack(m)) WHITES.push(m);
    const W = 100 / WHITES.length;
    const left = m => WHITES.filter(x => x < m).length * W;
    const BLENDS = { // [program, volume, octaves up, bank, file, pan (64=center), detune cents]
        'WORSHIP PAD':  [[89, 100, 0, 0, null, 64, 0], [49, 72, 0, 0, null, 40, -5], [52, 50, 0, 0, null, 88, 5]],
        'SOFT STRINGS': [[49, 100, 0, 0, null, 46, -4], [48, 64, 0, 0, null, 82, 4]],
        'CHOIR PAD':    [[52, 92, 0, 0, null, 52, -3], [89, 72, 0, 0, null, 76, 3]],
        'SHIMMER PAD':  [[89, 100, 0, 0, null, 64, 0], [49, 52, 1, 0, null, 84, 6]],
    };
    // Precomputed velocity curves (0 ms cost) applied only to Virtual, never to the Casio's MIDI output.
    const buildVel = fn => { const l = new Uint8Array(128); for (let v = 1; v < 128; v++) l[v] = Math.max(1, Math.min(127, Math.round(fn(v)))); return l; };
    const VEL_CURVES = {
        piano:      buildVel(v => 127 * Math.pow(v / 127, 0.80)),
        keys:       buildVel(v => 127 * Math.pow(v / 127, 0.85)),
        pad:        buildVel(v => 55 + (v / 127) * 57),
        sustained:  buildVel(v => 48 + (v / 127) * 68),
        wind_brass: buildVel(v => 35 + (v / 127) * 86),
        pluck_bass: buildVel(v => 127 * Math.pow(v / 127, 0.90)),
        default:    buildVel(v => v),
    };
    function velFamily(prog, role) {
        if (role === 'piano' || (role === undefined && prog <= 3)) return 'piano';
        if (role === 'synth_pad' || role === 'pad_glass' || (role === undefined && prog >= 88 && prog <= 95)) return 'pad';
        if (role === 'strings_ens' || role === 'synth_strings' || role === 'voice' || (role === undefined && prog >= 48 && prog <= 55)) return 'sustained';
        if (role === 'ep' || role === 'harpsi' || role === 'clav' || role === 'organ' || role === 'organ_pipe' || role === 'harmonium' || role === 'accordion' || role === 'bell' || role === 'mallet' || role === 'dulcimer' || (role === undefined && prog <= 23)) return 'keys';
        if (role === 'brass_solo' || role === 'brass_ens' || role === 'synth_brass' || role === 'sax' || role === 'reed' || role === 'flute' || role === 'harmonica' || (role === undefined && prog >= 56 && prog <= 79)) return 'wind_brass';
        if (role && (/guitar|bass|harp|pizz|ethnic_pluck|folk_pluck/.test(role))) return 'pluck_bass';
        if (role === undefined && (prog <= 39 || prog === 46 || prog === 47 || (prog >= 104 && prog <= 111))) return 'pluck_bass';
        return 'default';
    }
    const shapeVel = (v, fam) => (VEL_CURVES[fam] || VEL_CURVES.default)[Math.max(0, Math.min(127, Math.round(v)))];
    // Maps each Virtual sound to its eq.js role so Room reverb matches the instrument family.
    const GM_PROG_TO_ROLE = [
        'piano','piano','piano','piano','ep','ep','harpsi','clav',
        'bell','bell','bell','mallet','mallet','mallet','bell','dulcimer',
        'organ','organ','organ','organ_pipe','harmonium','accordion','harmonica','accordion',
        'guitar_acoustic','guitar_acoustic','guitar_jazz','guitar_clean','guitar_mute','guitar_drive','guitar_dist','guitar_drive',
        'bass','bass','bass','bass','bass_slap','bass_slap','bass_synth','bass_synth',
        'strings_solo','strings_solo','strings_solo','strings_solo','strings_ens','pizz','harp','ethnic_perc',
        'strings_ens','strings_ens','synth_strings','synth_strings','voice','voice','voice','hit',
        'brass_solo','brass_solo','brass_solo','brass_solo','brass_solo','brass_ens','synth_brass','synth_brass',
        'sax','sax','sax','sax','reed','reed','reed','reed',
        'flute','flute','flute','flute','flute','flute','flute','flute',
        'synth_lead','synth_lead','lead_soft','lead_soft','synth_lead','voice','synth_lead','bass_synth',
        'synth_pad','synth_pad','synth_pad','voice','pad_glass','pad_glass','synth_pad','synth_pad',
        'pad_glass','synth_pad','pad_glass','synth_pad','synth_pad','synth_pad','synth_pad','sfx',
        'ethnic_pluck','folk_pluck','folk_pluck','folk_pluck','mallet','bagpipe','strings_solo','ethnic_reed',
        'bell','ethnic_perc','mallet','ethnic_perc','ethnic_perc','ethnic_perc','ethnic_perc','ethnic_perc',
        'ethnic_perc','ethnic_perc','sfx','sfx','sfx','sfx','sfx','sfx'
    ];
    const SPECIAL_ROLES = { 2001: 'synth_pad', 2002: 'strings_ens', 2003: 'voice', 2004: 'pad_glass', 2005: 'piano', 2006: 'strings_ens', 2007: 'ep', 2008: 'organ_pipe', 2009: 'piano', 2010: 'ep' };
    // The first rule that fits the name wins: "Steel String Guitar" is a guitar, "Bagpipe" is not a pipe organ.
    const NAME_ROLES = [
        [/WORSHIP.*PAD|SHIMMER|AMBIENT.*PAD|\bPAD\b|SOUNDTRACK|GOBLIN/, 'synth_pad'],
        [/STEEL ?(DRUM|PAN)|KALIMBA|XYLO|MARIMBA|VIBRAPHONE|\bHANG\b|HANDPAN/, 'mallet'],
        [/PERCUSSION|DRUM|TIMPANI|CAJON|CONGA/, 'ethnic_perc'],
        [/GUITAR.*(DIST|OVERDRIVE)|(DIST|OVERDRIVE).*GUITAR/, 'guitar_dist'],
        [/JAZZ.*GUITAR|GUITAR.*JAZZ/, 'guitar_jazz'],
        [/(ELECTRIC|CLEAN).*GUITAR|GUITAR.*CLEAN/, 'guitar_clean'],
        [/GUITAR|NYLON|UKULELE/, 'guitar_acoustic'],
        [/BAGPIPE/, 'bagpipe'],
        [/RHODES|WURLI|PIANET|\bE[. -]*PIANO|\bFM[. -]*PIANO|ELECTRIC PIANO|\bEP\b|DX7/, 'ep'],
        [/PIANO|GRAND|STEINWAY|YAMAHA|CFX|BOSENDORFER/, 'piano'],
        [/PIPE|CHURCH|CHAPEL/, 'organ_pipe'],
        [/ORGAN|HAMMOND|B3|LESLIE/, 'organ'],
        [/ACCORDION|BANDONEON/, 'accordion'],
        [/HARMONICA/, 'harmonica'],
        [/HARPSI/, 'harpsi'],
        [/JAW HARP|BANJO|SITAR|KOTO/, 'folk_pluck'],
        [/SYNTH.*STRING/, 'synth_strings'],
        [/STRING|VIOLIN|CELLO|ORCH/, 'strings_ens'],
        [/\bHARP\b/, 'harp'],
        [/CHOIR|VOX|VOICE|AAH|OOH/, 'voice'],
        [/SYNTH.*BRASS/, 'synth_brass'],
        [/CLARINET|OBOE|BASSOON|ENGLISH HORN/, 'reed'],
        [/BRASS|TRUMPET|HORN|TROMBONE|TUBA/, 'brass_ens'],
        [/SAX/, 'sax'],
        [/FLUTE|\bPAN\b|RECORDER|OCARINA|WHISTLE|PICCOLO/, 'flute'],
        [/CRYSTAL/, 'pad_glass'],
        [/BELL|GLASS|GLOCKEN|CELESTA|MUSIC BOX/, 'bell'],
        [/(SYNTH|LATELY).*BASS|BASS.*(SYNTH|LEAD)/, 'bass_synth'],
        [/BASS/, 'bass'],
        [/SCI-?FI/, 'sfx'],
        [/CALLIOPE/, 'lead_soft'],
        [/STEEL|ACOUSTIC/, 'guitar_acoustic'],
        [/LEAD|SYNTH|SAW|SQUARE/, 'synth_lead'],
    ];
    const inferRoleFromName = n => NAME_ROLES.find(([re]) => re.test((n || '').toUpperCase()))?.[1] || 'generic';
    const inferMixFamily = n => /\bPAD\b|SHIMMER/i.test(n || '') ? 'pad' : (/STRING|CHOIR|VOX/i.test(n || '') && !/PIANO|GUITAR/i.test(n || '') ? 'sustained' : '');
    // Volume of each General MIDI sound that makes them all as loud as the grand piano (measured with a chord, v405).
    const LEVEL = [
        100, 104, 102, 115, 92, 106, 126, 112, 94, 120, 126, 79, 100, 126, 103, 120, 93, 89, 87, 93, 89, 105, 99, 101, 105, 114, 113, 108, 126, 83, 77, 77,
        117, 94, 117, 80, 109, 126, 74, 113, 76, 101, 74, 79, 120, 126, 83, 120, 104, 108, 105, 126, 122, 99, 126, 107, 83, 93, 81, 121, 69, 92, 98, 93,
        92, 89, 84, 85, 86, 90, 72, 79, 69, 83, 81, 87, 88, 89, 56, 62, 93, 87, 64, 89, 103, 74, 102, 80, 89, 100, 100, 100, 100, 100, 100, 100,
        101, 86, 101, 93, 86, 126, 86, 78, 102, 120, 126, 110, 110, 75, 76, 66, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100];
    // Every sound of Virtual, for the Mixer list. The ids stay the same for ever: presets keep them.
    const VIRTUAL = 'VIRTUAL', voicesOf = new Map(), familyOf = new Map(), tones = [];
    const addTone = (id, name, voices, family) => { voicesOf.set(id, voices); familyOf.set(id, family); tones.push({ id, name, category: VIRTUAL, bank: -1, lsb: 0, program: -1, label: name }); };
    const GRAND_ID = 2005;
    addTone(GRAND_ID, 'SPLENDID GRAND', [[0, 100, 0]], '');
    // Recordings of real instruments that come with the app (sounds/, made by tools/build-*.mjs); see loadBuilt.
    // length: of the recording, as the build prints it. v: raise it when the files change. casio: its tone when Virtual is off.
    const BUILT = {
        2006: { name: 'STUDIO STRINGS', file: 'strings', length: 8014800, v: 3, level: 112, bank: 30, family: 'sustained', casio: 271 },
        2007: { name: 'STUDIO RHODES', file: 'rhodes', length: 9353028, v: 3, level: 92, bank: 31, family: '', casio: 36 },
        2008: { name: 'STUDIO PIPE ORGAN', file: 'organ', length: 4741800, v: 1, level: 112, bank: 32, family: '', casio: 127 },
        2009: { name: 'HEADROOM PIANO', file: 'headroom', length: 13080000, v: 1, level: 127, bank: 33, family: '', casio: 1 }, // its author asks to keep this name
        2010: { name: 'STUDIO WURLITZER', file: 'wurli', length: 3291295, v: 1, level: 82, bank: 34, family: '', casio: 50 },
    };
    Object.entries(BUILT).forEach(([id, b]) => addTone(+id, b.name, [[0, b.level, 0, b.bank, +id]], b.family));
    Object.entries(BLENDS).forEach(([n, voices], i) => addTone(2001 + i, n, voices, n === 'SOFT STRINGS' ? 'sustained' : 'pad'));
    GM_INSTRUMENTS.forEach(g => g.programs.forEach(([n, t]) => addTone(1001 + n, t.toUpperCase(), [[n, LEVEL[n], 0]], g.name === 'Synth Pad' ? 'pad' : n >= 44 && n <= 54 && n !== 46 && n !== 47 ? 'sustained' : '')));
    const isVirtual = id => voicesOf.has(id);
    const roleOf = id => {
        const n = Number(id);
        if (SPECIAL_ROLES[n]) return SPECIAL_ROLES[n];
        if (n >= 1001 && n <= 1128) return GM_PROG_TO_ROLE[n - 1001] || 'generic';
        const t = tones.find(x => x.id === n);
        return inferRoleFromName(t?.name || t?.label);
    };

    // ---------------- the player's own sound files (.sf2) ----------------
    // They stay on this device (IndexedDB) and are never uploaded. Only the list is read at start; a file goes into
    // memory when a layer uses it. Ids come from the file name, so a preset finds the same file on another device.
    let own = []; // { id, name, size, bank, sounds: [names] }
    try { own = JSON.parse(localStorage.getItem('casioOwnSounds')) || []; } catch (e) {}
    const loaded = new Map(); // file id -> 'loading' | 'ready' | 'missing'
    const factory = tones.splice(0);
    function listOwn() {
        tones.length = 0;
        own.forEach(f => f.sounds.forEach((n, i) => {
            const label = (f.sounds.length > 1 ? n : f.name).toUpperCase();
            addTone(f.id + i, label, [[i, f.level || 80, 0, f.bank, f.id]], inferMixFamily(label));
        }));
        tones.push(...factory);
    }
    listOwn();
    async function store(mode, run) {
        const t = (await sf2OpenIDB()).transaction('sf2cache', mode), req = run(t.objectStore('sf2cache'));
        return new Promise((ok, no) => { t.oncomplete = () => ok(req.result); t.onabort = t.onerror = () => no(t.error); });
    }
    // Finds the sounds of a file and gives them a bank of their own, so they never collide with other files.
    // Some files stop dead when the key goes up (0.1 s), and SUS cannot stretch that: they get the 1 s of the Virtual piano.
    const RELEASE = 38, MIN_RELEASE = 0; // timecents: 0 is 1 s
    function readFile(buf, bank) {
        const d = new DataView(buf), tag = o => String.fromCharCode(...new Uint8Array(buf, o, 4)), names = [];
        if (buf.byteLength < 100 || tag(0) !== 'RIFF' || tag(8) !== 'sfbk' || d.getUint32(4, true) + 8 > buf.byteLength) return names;
        for (let o = 12; o + 12 <= buf.byteLength; o += 8 + d.getUint32(o + 4, true) + d.getUint32(o + 4, true) % 2) {
            if (tag(o) !== 'LIST' || tag(o + 8) !== 'pdta') continue;
            const at = o + 20, count = Math.min(128, d.getUint32(o + 16, true) / 38 - 1); // phdr comes first
            for (let i = 0; i < count; i++) {
                names.push(String.fromCharCode(...new Uint8Array(buf, at + i * 38, 20)).split('\0')[0].trim());
                d.setUint16(at + i * 38 + 20, i, true); d.setUint16(at + i * 38 + 22, bank, true);
            }
            for (let c = o + 12, end = o + 8 + d.getUint32(o + 4, true); c + 8 <= end; c += 8 + d.getUint32(c + 4, true)) {
                if (tag(c) !== 'igen') continue;
                for (let g = c + 8, to = g + d.getUint32(c + 4, true); g + 4 <= to; g += 4)
                    if (d.getUint16(g, true) === RELEASE && d.getInt16(g + 2, true) < MIN_RELEASE) d.setInt16(g + 2, MIN_RELEASE, true);
            }
            break;
        }
        return names;
    }
    const say = t => { $('sf2-own-status').textContent = t; };
    const nameOf = file => file.replace(/\.sf[23]$/i, '').replace(/[_\s]+/g, ' ').trim();
    const idOf = name => 10000 + [...name.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9999991, 7) * 128;
    async function addFiles(files) {
        const problems = [];
        for (const file of files) {
            const name = nameOf(file.name);
            say('Adding ' + name + '…');
            try {
                const buf = await file.arrayBuffer(), id = idOf(name), old = own.find(f => f.id === id), level = old?.level || file.level;
                let bank = old?.bank || 40;
                while (own.some(f => f.id !== id && f.bank === bank)) bank++;
                const sounds = readFile(buf, bank);
                if (!sounds.length) { problems.push(name + ' is damaged or is not an .sf2 file.'); continue; }
                // As a Blob: the browser refuses any other value over 133 MB.
                await store('readwrite', s => s.put({ name, buffer: new Blob([buf]) }, 'own:' + id));
                own = [...own.filter(f => f.id !== id), { id, name, size: buf.byteLength, bank, sounds, ...(level && { level }) }];
                localStorage.setItem('casioOwnSounds', JSON.stringify(own));
                if (loaded.get(id) === 'ready') window.pcSynth.removeBank('own' + id);
                loaded.delete(id);
            } catch (e) { console.error('[own sounds]', e); problems.push(name + ' could not be saved: there may not be enough space on this device.'); }
        }
        navigator.storage?.persist?.(); // ask the browser not to clear them
        listOwn(); Mixer.reload(); paintOwn(); engineReady();
        say(problems.join(' '));
        return !problems.length;
    }
    async function removeFile(id) {
        const f = own.find(x => x.id === id), used = f && PARTS.filter(p => fileOf(p) === id);
        if (!f) return;
        if (used.length) return say(f.name + ' is in use on ' + used.join(', ') + '. Choose another tone there first.');
        if (!confirm(`Remove "${f.name}" from this device?`)) return;
        await store('readwrite', s => s.delete('own:' + id));
        own = own.filter(x => x !== f);
        localStorage.setItem('casioOwnSounds', JSON.stringify(own));
        if (loaded.get(id) === 'ready') window.pcSynth.removeBank('own' + id);
        loaded.delete(id); f.sounds.forEach((n, i) => voicesOf.delete(id + i));
        listOwn(); Mixer.reload(); paintOwn(); paintCloud(); say('');
    }
    function paintOwn() {
        $('sf2-own').replaceChildren(...own.map(f => {
            const li = document.createElement('li'), t = document.createElement('span'), b = document.createElement('button');
            t.textContent = `${f.name} · ${Math.round(f.size / 1e6)} MB` + (f.sounds.length > 1 ? ` · ${f.sounds.length} sounds` : '');
            b.type = 'button'; b.textContent = 'Remove'; b.setAttribute('aria-label', 'Remove ' + f.name); b.addEventListener('click', () => removeFile(f.id));
            li.append(t, b); return li;
        }));
    }
    // The .sf2 files of the public Drive folder "Virtual Sounds" that this device does not have yet.
    // sounds/drive.json is its list: run tools/drive-sounds.mjs after adding files to the folder.
    // Google only lets a page read them through its API, with a key (free; limited to this site and to Drive, so it can be public).
    // Without a key the browser downloads each file and the player adds it with "Add your own sounds".
    const DRIVE_KEY = '';
    let cloud = [], getting = null; // getting: the AbortController of the download in progress
    const mb = n => n < 1e9 ? Math.max(1, Math.round(n / 1e6)) + ' MB' : (n / 1e9).toFixed(1) + ' GB';
    const missing = () => cloud.filter(c => !own.some(f => f.id === idOf(nameOf(c.name))));
    const HUGE = 200e6; // a tablet may not open them: only one by one
    const total = list => list.reduce((a, c) => a + c.size, 0);
    async function loadCloud() {
        try { const res = await fetch('sounds/drive.json', { cache: 'no-cache' }); if (res.ok) cloud = await res.json(); } catch (e) {} // no signal: no list
        paintCloud();
    }
    function paintCloud() {
        const list = missing(), all = list.filter(c => c.size <= HUGE), b = $('sf2-get');
        $('sf2-cloud-box').hidden = !list.length && !getting;
        $('sf2-cloud-count').textContent = `${list.length} · ${mb(total(list))}`;
        b.textContent = getting ? 'Stop downloading' : `Download missing sounds (${all.length} · ${mb(total(all))})`;
        b.hidden = !DRIVE_KEY || !all.length && !getting;
        $('sf2-cloud-help').hidden = !!DRIVE_KEY;
        $('sf2-cloud').replaceChildren(...list.map(c => {
            const li = document.createElement('li'), t = document.createElement('span'), d = document.createElement(DRIVE_KEY ? 'button' : 'a');
            t.textContent = `${nameOf(c.name)} · ${mb(c.size)}` + (c.size > HUGE ? ' · for a computer' : '');
            d.textContent = 'Download'; d.setAttribute('aria-label', 'Download ' + nameOf(c.name));
            if (DRIVE_KEY) { d.type = 'button'; d.disabled = !!getting; d.addEventListener('click', () => download([c])); }
            else { d.className = 'vk-link'; d.target = '_blank'; d.rel = 'noopener noreferrer'; d.href = 'https://drive.usercontent.google.com/download?export=download&confirm=t&id=' + c.id; }
            li.append(t, d); return li;
        }));
    }
    async function fetchCloud(c, signal, step) {
        const res = await fetch(`https://www.googleapis.com/drive/v3/files/${c.id}?alt=media&key=${DRIVE_KEY}`, { signal });
        if (!res.ok) throw new Error('Drive ' + res.status);
        const out = new Uint8Array(c.size), reader = res.body.getReader(); let at = 0, shown = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (at + value.length > c.size) throw new Error('size');
            out.set(value, at); at += value.length;
            if (at - shown > 1e6) { shown = at; step(at); }
        }
        if (at !== c.size) throw new Error('size');
        return out.buffer;
    }
    async function download(list) {
        if (getting || !list.length) return;
        const room = await navigator.storage?.estimate?.().catch(() => null), need = total(list);
        if (room?.quota && room.quota - room.usage < need) return say(`Not enough space on this device: ${mb(need)} needed, ${mb(room.quota - room.usage)} free. Download them one by one.`);
        if (need > 50e6 && !confirm(`Download ${list.length === 1 ? nameOf(list[0].name) : list.length + ' sounds'} (${mb(need)})? Better with Wi-Fi.`)) return;
        const job = getting = new AbortController(), failed = []; let ok = 0;
        paintCloud();
        for (const [i, c] of list.entries()) {
            const name = nameOf(c.name), tell = at => say(`Downloading ${list.length > 1 ? `${i + 1} of ${list.length}: ` : ''}${name} · ${Math.floor(at / c.size * 100)}%`);
            tell(0);
            try {
                const buf = await fetchCloud(c, job.signal, tell);
                if (await addFiles([{ name: c.name, level: c.level, arrayBuffer: async () => buf }])) ok++; else failed.push(name);
            } catch (e) {
                if (job.signal.aborted) break;
                console.error('[Drive sounds]', name, e); failed.push(name);
                if (!navigator.onLine) break;
            }
            paintCloud();
        }
        getting = null; paintCloud();
        say(`${ok} of ${list.length} sounds added to VIRTUAL.` + (failed.length ? ` Could not download: ${failed.join(', ')}. Try again later.` : ''));
    }
    const fileOf = p => voicesOf.get(currentTone[p]?.id)?.[0][4];
    // Level of each .sf2 against the others (the volume of its layer is scaled by it). Set by the Virtual level test.
    function setLevel(id, level) {
        const f = own.find(x => x.id === id); if (!f) return;
        f.level = Math.round(level);
        localStorage.setItem('casioOwnSounds', JSON.stringify(own));
        listOwn(); engineReady();
    }
    // A sound of BUILT travels as one compressed recording with all the notes, plus the .sf2 tables.
    // It is decoded here: the engine would do it at the first press of each key, inside the audio thread, and the sound would cut.
    async function loadBuilt({ file, length, v }) {
        const box = await window.caches?.open('casio-sounds').catch(() => null);
        const get = async ext => {
            const url = `sounds/${file}.${ext}?${v}`;
            let res = await box?.match(url);
            if (!res) {
                res = await fetch(url);
                if (!res.ok) throw new Error(url + ' ' + res.status);
                await box?.put(url, res.clone()).catch(() => {});
                for (const old of await box?.keys() || []) if (old.url.includes(`/sounds/${file}.${ext}?`) && !old.url.endsWith('?' + v)) await box.delete(old);
            }
            return res.arrayBuffer();
        };
        const [ogg, tables] = await Promise.all([get('ogg'), get('pdta')]);
        const audio = await new OfflineAudioContext(1, 1, 32000).decodeAudioData(ogg), sides = audio.numberOfChannels;
        const smpl = length * sides * 2, head = 88, buf = new ArrayBuffer(head + smpl + tables.byteLength), d = new DataView(buf);
        const put = (o, s, size) => { [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0))); if (size) d.setUint32(o + s.length, size, true); };
        put(0, 'RIFF', buf.byteLength - 8); put(8, 'sfbk');
        put(12, 'LIST', 48); put(20, 'INFO'); put(24, 'ifil', 4); d.setUint16(32, 2, true); d.setUint16(34, 4, true);
        put(36, 'isng', 8); put(44, 'EMU8000'); put(52, 'INAM', 8); put(60, 'Virtual');
        put(68, 'LIST', 12 + smpl); put(76, 'sdta'); put(80, 'smpl', smpl);
        const out = new Int16Array(buf, head, length * sides);
        for (let side = 0; side < sides; side++) {
            const x = audio.getChannelData(side), n = Math.min(length, x.length);
            for (let i = 0; i < n; i++) {
                out[side * length + i] = Math.max(-1, Math.min(1, x[i])) * 32767;
                if (i % 500000 === 499999) await new Promise(r => setTimeout(r)); // the screen keeps answering
            }
        }
        new Uint8Array(buf, head + smpl).set(new Uint8Array(tables));
        return buf;
    }
    let queue = Promise.resolve();
    function loadFile(id) {
        if (loaded.has(id) || !window.pcSynth) return;
        loaded.set(id, 'loading');
        queue = queue.then(async () => {
            const inUse = x => PARTS.some(p => fileOf(p) === x);
            if (!inUse(id)) return loaded.delete(id);
            // These files are big: the ones no layer uses leave the memory first.
            [...loaded].forEach(([x, s]) => { if (s === 'ready' && !inUse(x)) { window.pcSynth.removeBank('own' + x); loaded.delete(x); } });
            let buf = BUILT[id] ? await loadBuilt(BUILT[id]) : (await store('readonly', s => s.get('own:' + id)))?.buffer;
            if (buf instanceof Blob) buf = await buf.arrayBuffer();
            if (!buf) return loaded.set(id, 'missing');
            if (!BUILT[id]) readFile(buf, own.find(f => f.id === id).bank);
            await window.pcSynth.addBank(buf, 'own' + id);
            loaded.set(id, 'ready');
            engineReady();
        }).catch(e => { console.error('[own sounds]', e); loaded.set(id, 'missing'); if (BUILT[id]) setTimeout(() => loaded.delete(id), 10000); /* no signal: the next note tries again */ }).then(() => Mixer.refresh());
    }
    function status(p) {
        const s = fileOf(p) ? loaded.get(fileOf(p)) : isGrand(p) && !window.pcSynth?.grand?.ready ? 'loading' : 'ready';
        return s === 'missing' ? 'file not found' : window.sf2Ready && s === 'ready' ? 'on this device' : 'loading…';
    }
    const owns = p => isVirtual(currentTone[p]?.id);
    const PC_KEYS = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];

    const st = { on: { U1: true, U2: false, L: false }, power: true, splitMove: 0, labels: true, vel: 'touch' };
    try {
        const s = JSON.parse(localStorage.getItem('casioVirtual')) || {};
        if (Number.isInteger(s.splitMove)) st.splitMove = s.splitMove;
        if (s.vel === 'touch' || Number(s.vel) > 0) st.vel = s.vel;
        if (typeof s.power === 'boolean') st.power = s.power;
        if (typeof s.labels === 'boolean') st.labels = s.labels;
        PARTS.forEach(p => {
            if (typeof s.on?.[p] === 'boolean') st.on[p] = s.on[p];
        });
    } catch (e) {}
    // Split follows Octave, like the key the Mixer shows for the Casio; Split − / + move it from there.
    const splitKey = () => Math.max(LOW + 1, Math.min(HIGH - 1, splitKeyFor(globalOctave) + st.splitMove));
    const save = () => { try { localStorage.setItem('casioVirtual', JSON.stringify(st)); } catch (e) {} };

    let ready = false, sustain = false, pcBase = 60;
    const pointers = new Map(); // pointerId -> note under that finger (null = off the keys)
    const pressed = new Map();  // note -> Set of sources (fingers, computer keys)
    const sounding = new Map(); // note -> targets started at note-on, released on exactly those
    const casio = new Map();    // note -> Set of channels held on the real keyboard (display only)
    const typed = new Map();    // KeyboardEvent.code -> note

    // ---------------- sound ----------------
    // Lower off: the upper layers use the whole keyboard. Uppers off: Lower does.
    function layersFor(m) {
        const upper = ['U1', 'U2'].filter(p => st.on[p]);
        if (!st.on.L) return upper;
        return !upper.length || m < splitKey() ? ['L'] : upper;
    }
    // Each layer sounds where its tone is: Casio tones on the Casio, Virtual sounds on this device.
    // Without a Casio connected, its tones are imitated here, to practise.
    function start(m, vel) {
        stop(m); // re-strike of a note the sustain was holding
        const targets = [];
        layersFor(m).forEach(p => {
            const ch = CHANNEL[p];
            if (!owns(p) && midiOutput) { midiOutput.send([0x90 | ch, m, vel]); targets.push({ ch, note: m }); }
            else voiceOn(p, m, vel).forEach(([c, n]) => targets.push({ ch: c, note: n, pc: true }));
        });
        sounding.set(m, targets);
    }
    function stop(m) {
        (sounding.get(m) || []).forEach(t => {
            try { if (t.pc) t.ch < 0 ? grandOff(t.note) : window.pcSynth?.noteOff(t.ch, t.note); else midiOutput?.send([0x80 | t.ch, t.note, 0]); } catch (e) {}
        });
        sounding.delete(m);
    }
    function press(m, src, vel) {
        if (!pressed.has(m)) pressed.set(m, new Set());
        const first = !pressed.get(m).size;
        pressed.get(m).add(src);
        if (first) { start(m, vel); paintKeys(); }
    }
    function release(m, src) {
        const s = pressed.get(m);
        if (!s || !s.delete(src) || s.size) return;
        pressed.delete(m);
        if (!sustain) stop(m);
        paintKeys();
    }
    function releaseAll() {
        pointers.clear(); pressed.clear(); typed.clear(); casio.clear();
        [...sounding.keys()].forEach(stop);
        if (ready) paintKeys();
    }
    function setSustain(on) {
        sustain = on;
        if (!on) { [...up].forEach(letGo); [...sounding.keys()].forEach(m => { if (!pressed.has(m)) stop(m); }); }
        $('vkSustain').classList.toggle('on', on); $('vkSustain').setAttribute('aria-pressed', on);
        paintKeys();
    }
    // Notes played on the real keyboard: shown on the keys and in the chord name.
    function external(ch, m, on) {
        if (on) { if (!casio.has(m)) casio.set(m, new Set()); casio.get(m).add(ch); }
        else if (casio.get(m)?.delete(ch) && !casio.get(m).size) casio.delete(m);
        if (ready && $('view-synth').classList.contains('active')) paintKeys();
    }

    // ---------------- Virtual as a sound engine ----------------
    // Each layer has three channels of its own, for the sounds of a blend. A layer with a Casio tone uses the closest
    // sound (the Casio's program numbers follow General MIDI); it is only heard from the keys on the screen.
    const channels = p => [0, 3, 6].map(x => x + CHANNEL[p]);
    const voices = p => voicesOf.get(currentTone[p]?.id) || [[Math.max(0, currentTone[p]?.program ?? 0), LEVEL[Math.max(0, currentTone[p]?.program ?? 0)] ?? 100, 0]];
    const programs = {}; // channel -> program loaded
    const isGrand = p => currentTone[p]?.id === GRAND_ID;
    let grandSus = false;
    const grandSustained = new Set();
    const grandOff = n => { if (grandSus) grandSustained.add(n); else window.pcSynth?.grand?.noteOff(n); };
    function syncPrograms() {
        const s = window.pcSynth; if (!s) return;
        PARTS.forEach(p => {
            if (isGrand(p)) return s.grand?.ensure();
            voices(p).forEach(([prog, , , bank = 0, file, pan = 64, detune = 0], i) => {
                if (file && loaded.get(file) !== 'ready') return loadFile(file);
                const c = channels(p)[i], key = `${bank}:${prog}:${pan}:${detune}`;
                if (programs[c] === key) return;
                programs[c] = key;
                s.programChange(c, prog, bank);
                const pOff = (typeof eqState !== 'undefined' && eqState[p]?.[10] !== undefined ? eqState[p][10] : 64) - 64;
                s.applyCC(10, Math.max(0, Math.min(127, pan + pOff)), c);
                s.fineTune?.(c, detune);
            });
        });
    }
    function voiceOn(p, key, vel) {
        const s = window.pcSynth; if (!s || !st.power) return [];
        syncPrograms();
        if (isGrand(p)) {
            const n = Math.max(0, Math.min(127, key + globalTranspose + globalOctave * 12));
            grandSustained.delete(n);
            s.grand?.noteOn(n, shapeVel(vel, 'piano'));
            return [[-1, n]];
        }
        if (fileOf(p) && loaded.get(fileOf(p)) !== 'ready') return []; // still loading
        const ownRole = fileOf(p) ? roleOf(currentTone[p]?.id) : undefined;
        return voices(p).map(([prog, , up], i) => {
            const t = [channels(p)[i], Math.max(0, Math.min(127, key + globalTranspose + (globalOctave + up) * 12))];
            s.noteOn(...t, shapeVel(vel, velFamily(prog, ownRole)));
            return t;
        });
    }
    // Every control of a layer goes to its channels; the volume keeps the balance inside a blend.
    function cc(p, num, val) {
        const s = window.pcSynth; if (!s) return;
        if (num === 64) { // also with another tone loaded: the pedal can go up after the change
            grandSus = val >= 64;
            if (!grandSus) { grandSustained.forEach(n => s.grand?.noteOff(n)); grandSustained.clear(); }
        }
        if (isGrand(p)) return num === 7 ? s.grand?.setVol(val) : s.grand?.applyCC(num, val);
        if (num === 91) return s.setReverb(CHANNEL[p], val); // each layer has its own send
        const list = voices(p);
        channels(p).forEach((c, i) => s.applyCC(num,
            num === 7 ? Math.min(127, Math.round(val * (list[i]?.[1] ?? 0) / 100))
            : num === 10 ? Math.max(0, Math.min(127, (list[i]?.[5] ?? 64) + (val - 64)))
            : val, c));
    }
    // The sound engine has just loaded: give it the state of the Mixer.
    function engineReady() {
        if (!window.pcSynth) return;
        Object.keys(programs).forEach(c => delete programs[c]);
        syncPrograms();
        window.pcSynth.setGain(gain);
        PARTS.forEach(p => { if (ring[p] !== null) cc(p, 72, ring[p]); cc(p, 64, Math.max(...PARTS.map(x => physCC64[x]))); });
        PARTS.forEach(p => EQ_CONTROLS.forEach(ctrl => { const val = eqState[p][ctrl.cc] ?? ctrl.def; cc(p, ctrl.cc, ctrl.cc === 7 ? Mixer.gate(p, val) : val); }));
    }
    // A layer took a new tone. On Virtual the Casio goes silent on that layer; a Casio tone gets its volume back with its profile.
    function toneChanged(p) {
        dropHeld(p);
        syncPrograms();
        cc(p, 7, Mixer.gate(p, eqState[p][7] ?? 100));
        [10, 74, 91].forEach(n => cc(p, n, eqState[p][n] ?? (n === 91 ? 40 : 64)));
        if (ring[p] !== null) cc(p, 72, ring[p]);
        if (owns(p) && midiOutput) midiOutput.send([0xB0 | CHANNEL[p], 7, 0]);
        if (ready) showEngine();
    }

    // The Casio already moves the key numbers it sends with its own Octave Shift and Transpose, so Virtual follows them.
    // But each Casio tone brings its own octave to the layer: a tone with none (STAGE PIANO) goes under a Virtual sound,
    // or it would play one octave off. The layer stays silent on the Casio, so it is not heard.
    function prepareCasio(p) {
        if (!midiOutput) return;
        const ch = CHANNEL[p];
        [[0xB0 | ch, 7, 0], [0xB0 | ch, 0, 1], [0xB0 | ch, 32, 0], [0xC0 | ch, 0], [0xB0 | ch, 7, 0]].forEach(m => midiOutput.send(m));
    }
    // ---------------- on / off ----------------
    // Off: this device makes no sound at all (no cable connected, for example). The layers that had a Virtual sound take
    // the most similar tone of the Casio, and get their Virtual sound back when it is turned on.
    let replaced = {}, powerTimers = [];
    function substitute(id) {
        if (!isVirtual(id)) return id;
        if (id === GRAND_ID) return 1;
        if (BUILT[id]) return BUILT[id].casio;
        const blend = { 2001: 490, 2002: 271, 2003: 517, 2004: 490 }[id];
        if (blend) return blend;
        if (id <= 1128) return 637 + id - 1001; // GM TONES of the Casio, same order
        const n = own.find(f => id >= f.id && id < f.id + 128)?.name || '';
        return /guitar/i.test(n) ? 664 : /pad/i.test(n) ? 490 : /string/i.test(n) ? 271 : /organ/i.test(n) ? 92 : /choir|voice/i.test(n) ? 517 : 1;
    }
    const resolve = id => st.power ? id : substitute(id); // tones of a preset
    function setPower(on) {
        powerTimers.forEach(clearTimeout); powerTimers = [];
        releaseAll(); dropHeld(); window.pcSynth?.stopAll();
        const jobs = [], ctx = window.pcSynth?._ctx;
        if (on) {
            PARTS.forEach(p => { const r = replaced[p]; if (r && currentTone[p]?.id === r.now && isVirtual(r.was)) jobs.push([p, r.was]); });
            replaced = {};
        } else {
            const busy = PARTS.filter(p => !owns(p)).map(p => currentTone[p]?.id);
            PARTS.filter(owns).forEach(p => {
                const was = currentTone[p].id, now = [substitute(was), 490, 271, 517, 1].find(x => !busy.includes(x));
                busy.push(now); replaced[p] = { was, now }; jobs.push([p, now]);
            });
        }
        st.power = on; save();
        Mixer.reload();
        if (on) ctx?.resume(); else ctx?.suspend();
        // One tone at a time, like the scenes. A volume set by hand stays.
        jobs.forEach(([p, id], i) => powerTimers.push(setTimeout(() => {
            const chosen = activePart, vol = volManual[p] ? eqState[p][7] : null;
            Mixer.assign(p, id, true);
            if (vol !== null) { eqState[p][7] = vol; markVolumeManual(p, vol); sendCC(p, 7, vol); }
            switchEQ(chosen);
        }, i * 400)));
        paintPower(); refresh();
    }
    function paintPower() {
        const b = $('btnVirtual');
        b.textContent = 'Virtual: ' + (st.power ? 'On' : 'Off');
        b.setAttribute('aria-pressed', st.power);
        b.classList.toggle('active-tab', st.power);
    }

    // Level of Virtual against the Casio: one number per device, found with the microphone (Match the Casio volume).
    let gain = 2;
    try { const g = Number(localStorage.getItem('casioVirtualGain')); if (g > 0) gain = g; } catch (e) {}
    function setGain(g) { gain = g; try { localStorage.setItem('casioVirtualGain', g); } catch (e) {} window.pcSynth?.setGain(g); paintGain(); }
    function paintGain() { const el = $('vkGain'), v = $('vkGainVal'); if (el) el.value = gain; if (v) v.textContent = Number(gain).toFixed(2).replace(/\.?0+$/, '') + '×'; }
    // SUS on the Casio is a longer release (CC72). Virtual only listens to it: the app never sends it to the Casio.
    const ring = { U1: null, U2: null, L: null };
    const showSus = () => { const on = PARTS.filter(p => ring[p] !== null); $('vkSus').textContent = on.length ? 'Sustain received from the Casio: ' + on.map(p => p + ' ' + ring[p]).join(', ') + '.' : 'Press SUS on the Casio: if it sends its sustain, it shows here.'; };

    // Played on the Casio, for the layers that have a Virtual sound.
    // The Sustain button of this tab holds them too; the Casio is not told anything.
    const held = new Map(); // "channel:key" -> notes started
    const up = new Set();   // keys already released on the Casio that Sustain keeps sounding
    function letGo(k) { up.delete(k); (held.get(k) || []).forEach(([c, n]) => c < 0 ? grandOff(n) : window.pcSynth?.noteOff(c, n)); held.delete(k); }
    function dropHeld(p) { [...held.keys()].filter(k => !p || k.startsWith(CHANNEL[p] + ':')).forEach(letGo); }
    const PLAYED = new Set([1, 5, 11, 65, 66, 67, 71, 73, 74, 75, 76, 77, 78, 91, 93, 94]);
    function fromCasio([status, a, b]) {
        const cmd = status & 0xF0, ch = status & 0x0F, p = PARTS.find(x => CHANNEL[x] === ch);
        if (!p) return;
        if (cmd === 0x80 || cmd === 0x90 && !b) return sustain && held.has(ch + ':' + a) ? void up.add(ch + ':' + a) : letGo(ch + ':' + a);
        if (cmd === 0xB0 && a === 64) return PARTS.forEach(x => cc(x, 64, b)); // the pedal holds every layer
        if (cmd === 0xB0 && a === 72) { ring[p] = b; showSus(); return cc(p, 72, b); }
        if (!owns(p)) return;
        if (cmd === 0x90) { letGo(ch + ':' + a); held.set(ch + ':' + a, voiceOn(p, a, b)); }
        else if (cmd === 0xE0) channels(p).forEach(c => window.pcSynth?.bend(c, a | b << 7));
        else if (cmd === 0xB0 && PLAYED.has(a)) cc(p, a, b);
    }
    // What the browser says its own output takes; the cable adds almost nothing.
    function showEngine() {
        const c = window.pcSynth?._ctx, ms = c ? Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000) : 0;
        $('vkDelay').textContent = !ms ? 'Play a Virtual sound to see the delay of this device.' : `Delay of this device: about ${ms} ms. ` + (ms <= 20 ? 'Good for any sound.' : 'Best for pads and strings; keep the piano on the Casio.');
    }

    // ---------------- chord ----------------
    const CHORDS = { '0,4,7': '', '0,3,7': 'm', '0,4,7,10': '7', '0,4,7,11': 'maj7', '0,3,7,10': 'm7', '0,3,7,11': 'm(maj7)', '0,5,7': 'sus4', '0,2,7': 'sus2',
        '0,5,7,10': '7sus4', '0,3,6': 'dim', '0,3,6,9': 'dim7', '0,3,6,10': 'm7b5', '0,4,8': 'aug', '0,4,7,9': '6', '0,3,7,9': 'm6', '0,2,4,7': 'add9', '0,2,3,7': 'm(add9)',
        '0,2,4,7,10': '9', '0,2,4,7,11': 'maj9', '0,2,3,7,10': 'm9', '0,7': '5', '0,4,10': '7', '0,4,11': 'maj7', '0,3,10': 'm7' };
    function chordName(notes) {
        const pcs = [...new Set(notes.map(m => m % 12))];
        if (!pcs.length) return '';
        const bass = Math.min(...notes) % 12;
        if (pcs.length === 1) return NAMES[bass];
        for (const root of [bass, ...pcs.filter(x => x !== bass)]) {
            const k = CHORDS[pcs.map(x => (x - root + 12) % 12).sort((a, b) => a - b).join()];
            if (k !== undefined && (root === bass || pcs.length > 2)) return NAMES[root] + k + (root === bass ? '' : '/' + NAMES[bass]);
        }
        return '';
    }

    // ---------------- painting ----------------
    function paintKeys() {
        const notes = [...new Set([...pressed.keys(), ...sounding.keys(), ...casio.keys()])].sort((a, b) => a - b);
        document.querySelectorAll('#vkKeys button').forEach(k => k.classList.toggle('dn', notes.includes(Number(k.dataset.m))));
        const text = notes.map(name).join('  '), problem = notes.length ? '' : outputProblem();
        $('vkChord').textContent = chordName(notes) || (notes.length ? text : 'Play a key');
        const tr = globalTranspose, moved = [];
        if (globalOctave) moved.push('Octave ' + (globalOctave > 0 ? '+' : '−') + Math.abs(globalOctave));
        if (tr) moved.push('Transpose ' + (tr > 0 ? '+' : '−') + Math.abs(tr) + (chordName(notes) ? ': sounds ' + chordName(notes.map(m => m + tr + 24)) : ''));
        $('vkNotes').textContent = problem || [text, moved.join(' · ')].filter(Boolean).join('   ');
    }
    function outputProblem() {
        if (!st.power) return midiOutput ? 'Virtual is off: these keys play on the Casio.' : 'Virtual is off and the Casio is not connected. Turn Virtual on in the Mixer.';
        if (!PARTS.some(p => st.on[p])) return 'Turn on U1, U2 or L to hear sound.';
        const here = PARTS.filter(p => st.on[p] && (owns(p) || !midiOutput));
        if (here.length && !window.pcSynth) return 'The Virtual sound is not ready yet.';
        if (!midiOutput && here.some(p => !owns(p))) return 'The Casio is not connected: its tones are imitated on this device.';
        return '';
    }
    function range(p) {
        if (!st.on[p]) return 'Off';
        if (!Mixer.gate(p, 1)) return 'Muted in the Mixer';
        const upper = st.on.U1 || st.on.U2;
        if (!st.on.L || !upper) return 'Whole keyboard';
        return p === 'L' ? `${name(LOW)} to ${name(splitKey() - 1)}` : `${name(splitKey())} to ${name(HIGH)}`;
    }
    const press01 = (el, on) => { el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); };
    function paint() {
        PARTS.forEach(p => {
            const card = $('vkLayer-' + p);
            press01(card, st.on[p]);
            card.querySelector('.vk-tone').textContent = currentTone[p]?.text || '—';
            card.querySelector('small').textContent = range(p) + (owns(p) ? ' · Virtual' : '');
        });
        press01($('vkLabels'), st.labels);
        const upper = ['U1', 'U2'].filter(p => st.on[p]), split = !!(st.on.L && upper.length), at = left(splitKey());
        $('vkSplitDown').hidden = $('vkSplitUp').hidden = !split;
        $('vkZones').innerHTML = [...(st.on.L ? [['L', 0, split ? at : 100, 0, 2]] : []), ...upper.map((p, i) => [p, split ? at : 0, split ? 100 - at : 100, upper.length > 1 ? i : 0, upper.length > 1 ? 1 : 2])]
            .map(([p, x, w, row, h]) => `<div class="mx-${p}" style="left:${x}%;width:${w}%;top:${row * 26}px;height:${h * 26 - 2}px">${p}</div>`).join('');
        document.querySelectorAll('#vkKeys button').forEach(k => {
            const m = Number(k.dataset.m), p = layersFor(m)[0] || 'U1';
            k.className = (isBlack(m) ? 'vk-b' : 'vk-w') + ' mx-' + p;
            k.textContent = isBlack(m) ? '' : m % 12 === 0 ? name(m) : st.labels ? NAMES[m % 12] : '';
        });
        $('vkVelocity').value = st.vel;
        syncPrograms();
        paintKeys();
    }
    let queued = false;
    function refresh() {
        if (!ready || queued) return;
        queued = true;
        Promise.resolve().then(() => { queued = false; paint(); });
    }

    // ---------------- controls ----------------
    function keyAt(x, y) {
        const k = document.elementFromPoint(x, y)?.closest?.('#vkKeys button');
        return k ? { m: Number(k.dataset.m), box: k.getBoundingClientRect() } : null;
    }
    // Like striking nearer the edge of the key: the lower you touch, the louder.
    const velocity = (box, y) => st.vel === 'touch' ? Math.round(45 + 75 * Math.max(0, Math.min(1, (y - box.top) / box.height))) : Number(st.vel);

    function initKeys() {
        const kb = $('vkKeys');
        for (let m = LOW; m <= HIGH; m++) {
            const k = document.createElement('button');
            k.type = 'button'; k.tabIndex = -1; k.dataset.m = m;
            k.setAttribute('aria-label', name(m));
            k.style.left = (isBlack(m) ? left(m) - W * .31 : left(m)) + '%';
            k.style.width = (isBlack(m) ? W * .62 : W) + '%';
            kb.appendChild(k);
        }
        const move = e => {
            const hit = keyAt(e.clientX, e.clientY), old = pointers.get(e.pointerId), m = hit ? hit.m : null;
            if (m === old) return;
            pointers.set(e.pointerId, m);
            if (old != null) release(old, e.pointerId);
            if (hit) press(m, e.pointerId, velocity(hit.box, e.clientY));
        };
        kb.addEventListener('pointerdown', e => {
            if (e.button) return;
            e.preventDefault();
            try { kb.setPointerCapture(e.pointerId); } catch (x) {}
            pointers.set(e.pointerId, null);
            move(e);
        });
        kb.addEventListener('pointermove', e => { if (pointers.has(e.pointerId)) move(e); });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => kb.addEventListener(t, e => {
            const m = pointers.get(e.pointerId);
            pointers.delete(e.pointerId);
            if (m != null) release(m, e.pointerId);
        }));
        kb.addEventListener('contextmenu', e => e.preventDefault());
        // Screen readers activate a key with a click that has no pointer behind it.
        kb.addEventListener('click', e => {
            const k = e.target.closest('button');
            if (!k || e.detail) return;
            const m = Number(k.dataset.m);
            press(m, 'click', 90); setTimeout(() => release(m, 'click'), 500);
        });
    }

    function initTyping() {
        const active = () => $('view-synth').classList.contains('active');
        document.addEventListener('keydown', e => {
            if (!active() || e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.target.closest?.('select, textarea, input:not([type=range])')) return;
            const i = PC_KEYS.indexOf(e.code);
            if (i >= 0) {
                const m = pcBase + i;
                if (m > HIGH || typed.has(e.code)) return;
                e.preventDefault();
                typed.set(e.code, m);
                press(m, e.code, st.vel === 'touch' ? 90 : Number(st.vel));
            } else if (e.code === 'KeyZ' || e.code === 'KeyX') {
                pcBase = Math.max(LOW, Math.min(84, pcBase + (e.code === 'KeyZ' ? -12 : 12)));
                $('vkPcBase').textContent = name(pcBase);
            } else if (e.code === 'Space' && !e.target.closest?.('button, summary, input')) {
                e.preventDefault(); setSustain(true);
            }
        });
        document.addEventListener('keyup', e => {
            if (typed.has(e.code)) { const m = typed.get(e.code); typed.delete(e.code); release(m, e.code); }
            else if (e.code === 'Space' && active() && !e.target.closest?.('button, summary, input')) setSustain(false);
        });
        window.addEventListener('blur', releaseAll);
        window.addEventListener('pagehide', releaseAll);
        document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
        document.querySelectorAll('.nav-tab').forEach(t => t.addEventListener('click', () => {
            releaseAll();
            if (t.dataset.target === 'view-synth') { refresh(); requestAnimationFrame(() => scrollTo(pcBase)); }
        }));
    }
    function scrollTo(m) { const b = $('vkScroll'); b.scrollLeft = left(m) / 100 * b.scrollWidth - 8; }

    function init() {
        $('vkLayers').innerHTML = PARTS.map(p => `<button type="button" class="vk-layer mx-${p}" id="vkLayer-${p}"><b>${p}</b><span><span class="vk-tone"></span><small></small></span></button>`).join('');
        setInterval(() => { if ($('vkMore').open && !document.hidden && $('view-synth').classList.contains('active')) showEngine(); }, 2000);
        $('vkMore').addEventListener('toggle', showEngine);
        paintOwn(); showSus(); paintPower(); loadCloud();
        $('sf2-get').addEventListener('click', () => getting ? getting.abort() : download(missing().filter(c => c.size <= HUGE)));
        $('btnVirtual').addEventListener('click', () => setPower(!st.power));
        $('sf2-file').addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await addFiles(files); });
        // The page closes: a layer that was on Virtual would stay silent on the Casio.
        window.addEventListener('pagehide', () => PARTS.filter(owns).forEach(p => midiOutput?.send([0xB0 | CHANNEL[p], 7, eqState[p][7] ?? 100])));
        window.addEventListener('pageshow', e => { if (e.persisted) PARTS.filter(owns).forEach(p => midiOutput?.send([0xB0 | CHANNEL[p], 7, 0])); });
        initKeys();
        initTyping();

        PARTS.forEach(p => $('vkLayer-' + p).addEventListener('click', () => { releaseAll(); st.on[p] = !st.on[p]; save(); refresh(); }));
        $('vkSustain').addEventListener('click', () => setSustain(!sustain));
        $('vkLabels').addEventListener('click', () => { st.labels = !st.labels; save(); refresh(); });
        $('vkGain')?.addEventListener('input', e => setGain(Number(e.target.value)));
        paintGain();
        $('vkVelocity').addEventListener('change', e => { st.vel = e.target.value; save(); });
        const moveSplit = d => { const k = splitKey() + d; if (k <= LOW || k >= HIGH) return; releaseAll(); st.splitMove = k - splitKeyFor(globalOctave); save(); refresh(); };
        $('vkSplitDown').addEventListener('click', () => moveSplit(-1));
        $('vkSplitUp').addEventListener('click', () => moveSplit(1));
        const slide = d => { const b = $('vkScroll'); b.scrollBy({ left: d * b.scrollWidth * 7 / WHITES.length, behavior: 'smooth' }); };
        $('vkLeft').addEventListener('click', () => slide(-1));
        $('vkRight').addEventListener('click', () => slide(1));
        ready = true;
        paint();
    }
    return { init, refresh, external, releaseAll, get tones() { return st.power ? tones : []; }, get power() { return st.power; }, resolve, isVirtual, roleOf, owns, family: id => familyOf.get(id), cc, fromCasio, toneChanged, dropHeld, engineReady, addFiles, status, prepareCasio, setGain, get gain() { return gain; },
        get files() { return own.map(f => ({ id: f.id, name: f.name, level: f.level || 80 })); }, setLevel, fileReady: id => loaded.get(id) === 'ready', _shapeVel: shapeVel, _velFamily: velFamily, _blends: BLENDS };
})();
