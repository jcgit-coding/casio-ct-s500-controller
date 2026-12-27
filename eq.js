// Short English descriptions under each EQ control (the whole Mixer UI is in English); ctrl.tip stays as tooltip.
const EQ_DESC = {
    7: "Part volume", 11: "Dynamics: lowers level, keeps the tone",
    74: "Brightness: opens or closes the filter", 71: "Boost around the cutoff",
    73: "How fast the sound starts",
    76: "Vibrato speed", 77: "Vibrato depth", 78: "Time before vibrato starts",
    91: "Amount of reverb", 93: "Amount of chorus (width)", 94: "Amount of echo (delay)",
    1: "Modulation wheel amount", 5: "Glide duration",
    65: "Slides between notes", 66: "Holds only notes already pressed", 67: "Softens the volume"
};

// Every EQ control, in the order it is sent to the keyboard.
const EQ_CONTROLS = [
    { label: 'Volume',     cc: 7,  def: 100, tip: 'Volume' },
    { label: 'Expression', cc: 11, def: 127, tip: 'EXPRESSION (dynamics)' },
    { label: 'Cutoff',     cc: 74, def: 64,  tip: 'Filter Cutoff Frequency' },
    { label: 'Resonance',  cc: 71, def: 64,  tip: 'Filter Resonance' },
    { label: 'Attack',     cc: 73, def: 64,  tip: 'Attack Time (hammer strike / bow)' },
    { label: 'Rate',       cc: 76, def: 64,  tip: 'Vibrato Rate' },
    { label: 'Depth',      cc: 77, def: 64,  tip: 'Vibrato Depth' },
    { label: 'Delay',      cc: 78, def: 64,  tip: 'Vibrato Delay' },
    { label: 'Reverb',     cc: 91, def: 40,  tip: 'Reverb Send' },
    { label: 'Chorus',     cc: 93, def: 0,   tip: 'Chorus Send' },
    { label: 'Echo',       cc: 94, def: 0,   tip: 'Delay Send' },
    { label: 'Modulation', cc: 1,  def: 0,   tip: 'Modulation Wheel' },
    { label: 'Glide time', cc: 5,  def: 30,  tip: 'Portamento Time (glide)' },
    { label: 'Portamento', cc: 65, def: 0,   tip: 'Portamento On/Off (glide)', type: 'switch' },
    { label: 'Sostenuto',  cc: 66, def: 0,   tip: 'Sostenuto Pedal (active notes only)', type: 'switch' },
    { label: 'Soft pedal', cc: 67, def: 0,   tip: 'Soft Pedal (reduces volume)', type: 'switch' },
];
// Layout: every control in sight, grouped by what it does.
const EQ_SECTIONS = [['Volume', [7, 11]], ['Filters', [74, 71]], ['Envelope', [73]], ['Vibrato (LFO)', [76, 77, 78]],
    ['Spatial Effects', [91, 93, 94]], ['Modulation', [1, 5]], ['Pedals & Glide', [65, 66, 67]]];


let currentEnv = 'Studio';
// Verified CT-S500 CCs: 71=Resonance 73=Attack 74=Cutoff 76=VibRate 77=VibDepth 78=VibDelay 91=Reverb 93=Chorus 94=Echo
// CC102/103/104 (Casio "EQ" Low/Mid/High) removed — verified the CT-S500 ignores them.
// CC72 (Release) excluded from EQ state — the app never sends it (it is the Casio's own sustain)
// CC75 (Decay) excluded — unverified on CT-S500, caused tone distortion at non-neutral values
// Casio Categories (raw_tones): PIANO HARPSICHORD ELEC.PIANO CLAVI VIB./CHROM.PERC. ELEC.ORGAN PIPE ORGAN ACCORDION
//   ACOUS.GUITAR ELEC.GUITAR ACOUS.BASS ELEC.BASS SOLO STRINGS STRING ENSEMBLE SOLO BRASS BRASS ENSEMBLE
//   SAX REED PIPE CHOIR EDM SYNTH CASIO CLASSIC INDIAN INDONESIAN ARABIC CHINESE BRAZILIAN ETHNIC OTHERS GM TONES
// SYNTH-BASS/LEAD/PAD/BRASS aplican al PC Synth GM (no existen como Casio categories)
const activeCategories = { U1: 'PIANO', U2: 'PIANO', L: 'PIANO' };

// ======================================================================
//  TONE PROFILES  --  role-based Studio / Live / Hall / Jazz
//  Every tone in raw_tones.js resolves to a ROLE: first by its exact name
//  (TONE_ROLE, 764 entries), then by category (CAT_ROLE). Each role defines
//  a Studio base profile; Live / Hall / Jazz derive from it via derive().
//  Only CCs the CT-S500 honours are used (71,73,74,76,77,78,91,93,94).
//  For the bipolar controls 64 = the tone's designed neutral, kept wherever
//  neutral is the musically correct choice (e.g. no vibrato on piano).
// ======================================================================
const ROLES = {
    piano:          { 74:72, 71:64, 73:58, 76:64, 77:64, 78:64, 91:22, 93:0,  94:0 },
    piano_pad:      { 74:70, 71:64, 73:70, 76:66, 77:66, 78:70, 91:44, 93:24, 94:14 },
    ep:             { 74:70, 71:64, 73:60, 76:66, 77:64, 78:64, 91:22, 93:20, 94:0 },
    harpsi:         { 74:80, 71:70, 73:52, 76:64, 77:64, 78:64, 91:16, 93:0,  94:0 },
    clav:           { 74:82, 71:70, 73:52, 76:64, 77:64, 78:64, 91:14, 93:22, 94:0 },
    mallet:         { 74:80, 71:66, 73:58, 76:64, 77:64, 78:64, 91:26, 93:8,  94:0 },
    bell:           { 74:88, 71:64, 73:54, 76:64, 77:64, 78:64, 91:34, 93:10, 94:10 },
    dulcimer:       { 74:84, 71:64, 73:50, 76:64, 77:64, 78:64, 91:28, 93:8,  94:4 },
    organ:          { 74:74, 71:64, 73:58, 76:78, 77:74, 78:64, 91:24, 93:26, 94:0 },
    organ_pipe:     { 74:72, 71:64, 73:62, 76:64, 77:64, 78:64, 91:50, 93:0,  94:18 },
    accordion:      { 74:74, 71:68, 73:56, 76:64, 77:64, 78:64, 91:20, 93:14, 94:0 },
    harmonica:      { 74:74, 71:70, 73:58, 76:64, 77:64, 78:64, 91:22, 93:4,  94:0 },
    harmonium:      { 74:74, 71:70, 73:60, 76:64, 77:64, 78:64, 91:26, 93:8,  94:0 },
    bagpipe:        { 74:76, 71:72, 73:60, 76:64, 77:64, 78:64, 91:18, 93:12, 94:0 },
    guitar_acoustic:{ 74:76, 71:66, 73:58, 76:64, 77:64, 78:64, 91:22, 93:10, 94:0 },
    guitar_12str:   { 74:78, 71:66, 73:56, 76:64, 77:64, 78:64, 91:24, 93:20, 94:0 },
    guitar_jazz:    { 74:60, 71:64, 73:60, 76:64, 77:64, 78:64, 91:24, 93:8,  94:0 },
    guitar_clean:   { 74:80, 71:66, 73:58, 76:66, 77:64, 78:64, 91:22, 93:24, 94:8 },
    guitar_drive:   { 74:76, 71:70, 73:56, 76:68, 77:64, 78:64, 91:22, 93:12, 94:8 },
    guitar_dist:    { 74:74, 71:72, 73:54, 76:66, 77:64, 78:64, 91:20, 93:8,  94:10 },
    guitar_mute:    { 74:72, 71:66, 73:52, 76:64, 77:64, 78:64, 91:16, 93:4,  94:0 },
    guitar_synth:   { 74:80, 71:68, 73:60, 76:68, 77:68, 78:68, 91:26, 93:26, 94:16 },
    guitar_pad:     { 74:66, 71:62, 73:78, 76:66, 77:66, 78:72, 91:44, 93:22, 94:16 },
    guitar_talk:    { 74:78, 71:74, 73:54, 76:72, 77:70, 78:64, 91:18, 93:10, 94:10 },
    folk_pluck:     { 74:82, 71:66, 73:54, 76:64, 77:64, 78:64, 91:18, 93:6,  94:0 },
    bass:           { 74:68, 71:64, 73:58, 76:64, 77:64, 78:64, 91:10, 93:0,  94:0 },
    bass_slap:      { 74:78, 71:68, 73:50, 76:64, 77:64, 78:64, 91:12, 93:12, 94:6 },
    bass_synth:     { 74:72, 71:68, 73:54, 76:64, 77:64, 78:64, 91:10, 93:10, 94:0 },
    seq_bass:       { 74:76, 71:70, 73:48, 76:64, 77:64, 78:64, 91:10, 93:14, 94:4 },
    strings_solo:   { 74:74, 71:66, 73:70, 76:70, 77:72, 78:68, 91:32, 93:6,  94:0 },
    strings_ens:    { 74:72, 71:64, 73:78, 76:70, 77:68, 78:72, 91:40, 93:16, 94:12 },
    synth_strings:  { 74:78, 71:68, 73:78, 76:70, 77:70, 78:68, 91:36, 93:22, 94:14 },
    pad_strings:    { 74:78, 71:68, 73:76, 76:70, 77:72, 78:70, 91:40, 93:24, 94:16 },
    pad_strings_fast:{ 74:78, 71:68, 73:64, 76:70, 77:72, 78:70, 91:40, 93:24, 94:16 }, // keeps its quick attack
    pad_saw:        { 74:80, 71:66, 73:74, 76:64, 77:70, 78:80, 91:46, 93:30, 94:18 },
    pad_glass:      { 74:82, 71:64, 73:66, 76:70, 77:72, 78:76, 91:52, 93:30, 94:22 },
    harp:           { 74:80, 71:64, 73:58, 76:64, 77:64, 78:64, 91:30, 93:6,  94:0 },
    pizz:           { 74:72, 71:64, 73:56, 76:64, 77:64, 78:64, 91:22, 93:6,  94:0 },
    hit:            { 74:74, 71:66, 73:50, 76:64, 77:64, 78:64, 91:28, 93:0,  94:14 },
    brass_solo:     { 74:76, 71:66, 73:60, 76:70, 77:68, 78:66, 91:24, 93:0,  94:0 },
    brass_ens:      { 74:76, 71:66, 73:58, 76:64, 77:64, 78:64, 91:26, 93:8,  94:0 },
    brass_hard:     { 74:82, 71:70, 73:54, 76:64, 77:64, 78:64, 91:22, 93:6,  94:0 },
    synth_brass:    { 74:80, 71:70, 73:56, 76:64, 77:64, 78:64, 91:22, 93:18, 94:12 },
    sax:            { 74:76, 71:66, 73:60, 76:72, 77:72, 78:66, 91:26, 93:6,  94:0 },
    reed:           { 74:78, 71:70, 73:62, 76:70, 77:68, 78:66, 91:26, 93:0,  94:0 },
    flute:          { 74:82, 71:60, 73:68, 76:72, 77:70, 78:68, 91:34, 93:4,  94:0 },
    voice:          { 74:68, 71:62, 73:80, 76:66, 77:68, 78:74, 91:50, 93:18, 94:16 },
    vocoder:        { 74:76, 71:70, 73:60, 76:70, 77:68, 78:66, 91:30, 93:24, 94:14 },
    synth_lead:     { 74:80, 71:68, 73:58, 76:66, 77:66, 78:68, 91:22, 93:24, 94:10 },
    lead_soft:      { 74:74, 71:60, 73:62, 76:64, 77:66, 78:66, 91:26, 93:20, 94:8 },
    pluck:          { 74:84, 71:60, 73:40, 76:64, 77:64, 78:64, 91:18, 93:12, 94:0 },
    arp:            { 74:86, 71:64, 73:38, 76:64, 77:64, 78:64, 91:24, 93:22, 94:12 },
    synth_pad:      { 74:72, 71:66, 73:78, 76:64, 77:64, 78:80, 91:48, 93:30, 94:20 },
    edm:            { 74:84, 71:70, 73:54, 76:64, 77:64, 78:64, 91:20, 93:30, 94:14 },
    ethnic_string:  { 74:74, 71:64, 73:60, 76:72, 77:74, 78:66, 91:30, 93:8,  94:6 },
    ethnic_pluck:   { 74:82, 71:66, 73:52, 76:64, 77:64, 78:64, 91:24, 93:6,  94:4 },
    ethnic_flute:   { 74:80, 71:62, 73:66, 76:72, 77:72, 78:68, 91:32, 93:4,  94:4 },
    ethnic_reed:    { 74:78, 71:72, 73:56, 76:72, 77:70, 78:66, 91:24, 93:6,  94:6 },
    ethnic_perc:    { 74:78, 71:66, 73:46, 76:64, 77:64, 78:64, 91:30, 93:4,  94:8 },
    sfx:            { 74:64, 71:64, 73:50, 76:64, 77:64, 78:64, 91:40, 93:0,  94:16 },
    generic:        { 74:72, 71:66, 73:62, 76:66, 77:64, 78:64, 91:22, 93:15, 94:0 }
};

// Casio category -> default role (last-resort fallback for tone names absent
// from TONE_ROLE, e.g. tones driven over the PC Synth / GM set).
const CAT_ROLE = {
    'PIANO': 'piano', 'HARPSICHORD': 'harpsi', 'ELEC.PIANO': 'ep', 'CLAVI': 'clav',
    'VIB./CHROM.PERC.': 'mallet', 'ELEC.ORGAN': 'organ', 'PIPE ORGAN': 'organ_pipe',
    'ACCORDION': 'accordion', 'ACOUS.GUITAR': 'guitar_acoustic', 'ELEC.GUITAR': 'guitar_clean',
    'ACOUS.BASS': 'bass', 'ELEC.BASS': 'bass', 'SYNTH-BASS': 'bass_synth',
    'SOLO STRINGS': 'strings_solo', 'STRING ENSEMBLE': 'strings_ens', 'SOLO BRASS': 'brass_solo',
    'BRASS ENSEMBLE': 'brass_ens', 'SYNTH-BRASS': 'synth_brass', 'SAX': 'sax', 'REED': 'reed',
    'PIPE': 'flute', 'CHOIR': 'voice', 'EDM SYNTH': 'edm', 'CASIO CLASSIC': 'generic',
    'INDIAN': 'ethnic_string', 'INDONESIAN': 'ethnic_perc', 'ARABIC': 'ethnic_string',
    'CHINESE': 'ethnic_string', 'BRAZILIAN': 'ethnic_pluck', 'ETHNIC OTHERS': 'folk_pluck',
    'GM TONES': 'generic', 'SYNTH-LEAD': 'synth_lead', 'SYNTH-PAD': 'synth_pad'
};

// Tone name (uppercased, exactly as parsed from raw_tones.js) -> role.
// One entry per tone, so no tone ever needs the category fallback.
const TONE_ROLE = {
    "STAGE PIANO": "piano",
    "CLASSIC GRAND": "piano",
    "BALLAD PIANO": "piano",
    "BRIGHT PIANO": "piano",
    "MELLOW ROCK PIANO": "piano",
    "MELLOW PIANO": "piano",
    "DYNAMIC PIANO": "piano",
    "ADV PIANO PAD": "piano_pad",
    "GRAND PIANO": "piano",
    "AMBIENT PIANO": "piano",
    "POP PIANO": "piano",
    "ROCK PIANO": "piano",
    "DANCE PIANO": "piano",
    "LA PIANO": "piano",
    "BREEZING PIANO": "piano",
    "TACK PIANO": "piano",
    "WIDE GRAND PIANO": "piano",
    "MONO PIANO": "piano",
    "HONKY-TONK 1": "piano",
    "HONKY-TONK 2": "piano",
    "OCTAVE PIANO 1": "piano",
    "OCTAVE PIANO 2": "piano",
    "BASS/PIANO": "piano",
    "STRINGS PIANO": "piano_pad",
    "PIANO PAD": "piano_pad",
    "MODULATED PIANO": "piano_pad",
    "VOICE PIANO": "piano_pad",
    "NEW AGE PIANO": "piano_pad",
    "ELEC.GRAND PIANO": "piano",
    "AMP E.GRAND": "ep",
    "MODERN E.G.PIANO": "ep",
    "HARPSICHORD 1": "harpsi",
    "HARPSICHORD 2": "harpsi",
    "COUPLED HARPSICHORD": "harpsi",
    "AMBIENT HARPSICHORD": "harpsi",
    "STAGE E.PIANO": "ep",
    "GALAXIA EP": "ep",
    "PHASER E.PIANO": "ep",
    "DYNO E.PIANO": "ep",
    "AMP 60'S E.PIANO": "ep",
    "LUCENT EP": "ep",
    "DYNAMIC EP": "ep",
    "ELEC.PIANO 1": "ep",
    "ELEC.PIANO 2": "ep",
    "ELEC.PIANO 3": "ep",
    "ELEC.PIANO 4": "ep",
    "ELEC.PIANO 5": "ep",
    "ELEC.PIANO 6": "ep",
    "TREM 60'S E.PIANO": "ep",
    "60'S E.PIANO": "ep",
    "AMP E.PIANO 1": "ep",
    "AMP E.PIANO 2": "ep",
    "PAN E.PIANO": "ep",
    "DIGITAL E.PIANO 1": "ep",
    "DIGITAL E.PIANO 2": "ep",
    "DIGITAL E.PIANO 3": "ep",
    "WIDE E.PIANO": "ep",
    "MELLOW E.PIANO": "ep",
    "WAH E.PIANO": "ep",
    "CRUNCH E.PIANO": "ep",
    "DIZZY E.PIANO": "ep",
    "ADV E.PIANO PAD 1": "piano_pad",
    "ADV E.PIANO PAD 2": "piano_pad",
    "E.PIANO PAD": "piano_pad",
    "CLAVI 1": "clav",
    "WAH CLAV": "clav",
    "AMP CLAVI": "clav",
    "CLAVI 2": "clav",
    "CLAVI 3": "clav",
    "CLAVI 4": "clav",
    "CLAVI 5": "clav",
    "CLAVI 6": "clav",
    "VIBRAPHONE 1": "mallet",
    "AMBIENT VIBRAPHONE": "mallet",
    "VIBRAPHONE 2": "mallet",
    "VIBRAPHONE 3": "mallet",
    "VIBRAPHONE WIDE": "mallet",
    "ADV VIBRAPHONE PAD": "mallet",
    "MARIMBA": "mallet",
    "ADV MARIMBA PAD": "mallet",
    "XYLOPHONE": "mallet",
    "CELESTA": "bell",
    "GLOCKENSPIEL": "bell",
    "MUSIC BOX": "bell",
    "ORGEL": "bell",
    "TUBULAR BELL": "bell",
    "CHURCH BELLS": "bell",
    "JS ORGAN": "organ",
    "AMP ORGAN 1": "organ",
    "ROCK ORGAN 1": "organ",
    "HARD ROCK ORGAN": "organ",
    "GOSPEL ORGAN 1": "organ",
    "VELO.ORGAN": "organ",
    "F-ORGAN": "organ",
    "V-ORGAN": "organ",
    "RTF FD ORGAN": "organ",
    "ROCK OD ORGAN": "organ",
    "TREMOLO ORGAN": "organ",
    "DP ORGAN": "organ",
    "JAZZ ORGAN 1": "organ",
    "JAZZ ORGAN 2": "organ",
    "ELEC.ORGAN 1": "organ",
    "ELEC.ORGAN 2": "organ",
    "ELEC.ORGAN 3": "organ",
    "ELEC.ORGAN 4": "organ",
    "ELEC.ORGAN 5": "organ",
    "PERC.ORGAN 1": "organ",
    "PERC.ORGAN 2": "organ",
    "GOSPEL ORGAN 2": "organ",
    "FULL DRAWBAR": "organ",
    "ROCK ORGAN 2": "organ",
    "ROCK ORGAN 3": "organ",
    "CLICK ORGAN": "organ",
    "70'S ORGAN": "organ",
    "ORGAN PAD": "organ_pipe",
    "THEATER ORGAN": "organ_pipe",
    "PERC.ORGAN 3": "organ",
    "ELEC.ORGAN 6": "organ",
    "AMP ORGAN 2": "organ",
    "AMP ORGAN 3": "organ",
    "ORGAN FLUTE": "organ_pipe",
    "PUFF ORGAN": "organ_pipe",
    "REED ORGAN": "organ_pipe",
    "ROTARY F-ORGAN": "organ",
    "ROTARY V-ORGAN": "organ",
    "CHAPEL ORGAN": "organ_pipe",
    "PIPE ORGAN 1": "organ_pipe",
    "PIPE ORGAN 2": "organ_pipe",
    "PIPE ORGAN 3": "organ_pipe",
    "ACCORDION FRENCH 1": "accordion",
    "ACCORDION FRENCH 2": "accordion",
    "ACCORDION FRENCH 3": "accordion",
    "ACCORDION ITALY 1": "accordion",
    "ACCORDION ITALY 2": "accordion",
    "ACCORDION": "accordion",
    "BANDONEON": "accordion",
    "BANDONEON SOLO": "accordion",
    "HARMONICA 1": "accordion",
    "HARMONICA 2": "accordion",
    "DYNAMIC NYLON GUITAR": "guitar_acoustic",
    "DYNAMIC STEEL GUITAR": "guitar_acoustic",
    "GUITAR PAD": "guitar_pad",
    "NYLON GUITAR VELO.SLIDE": "guitar_acoustic",
    "STEEL GUITAR VELO.SLIDE": "guitar_acoustic",
    "NYLON STR.GUITAR 1": "guitar_acoustic",
    "NYLON STR.GUITAR 2": "guitar_acoustic",
    "NYLON STR.GUITAR 3": "guitar_acoustic",
    "STEEL STR.GUITAR 1": "guitar_acoustic",
    "STEEL STR.GUITAR 2": "guitar_acoustic",
    "STEEL STR.GUITAR 3": "guitar_acoustic",
    "STEEL STR.GUITAR 4": "guitar_acoustic",
    "12 STR.GUITAR": "guitar_12str",
    "MANDOLIN": "folk_pluck",
    "UKULELE": "folk_pluck",
    "VERSATILE NYLON GUITAR": "guitar_acoustic",
    "VERSATILE STEEL GUITAR": "guitar_acoustic",
    "CLEAN LEAD GUITAR": "guitar_clean",
    "DISTORTION GUITAR 1": "guitar_dist",
    "DOUBLE TRACK GUITAR": "guitar_drive",
    "SOLO FEEDBACK GUITAR": "guitar_dist",
    "CRY DIST GUITAR": "guitar_dist",
    "TALK GUITAR OH-YEAH": "guitar_talk",
    "SOLO GUITAR SYNTH": "guitar_synth",
    "JAZZ GUITAR 1": "guitar_jazz",
    "JAZZ GUITAR 2": "guitar_jazz",
    "OD OCT JAZZ GUITAR": "guitar_jazz",
    "CRUNCH JAZZ GUITAR": "guitar_jazz",
    "CLEAN GUITAR 1": "guitar_clean",
    "CLEAN GUITAR 2": "guitar_clean",
    "CLEAN GUITAR 3": "guitar_clean",
    "CLEAN GUITAR 4": "guitar_clean",
    "CLEAN GUITAR 5": "guitar_clean",
    "CLEAN GUITAR 6": "guitar_clean",
    "CLEAN GUITAR 7": "guitar_clean",
    "CHORUS CLEAN GUITAR 1": "guitar_clean",
    "CHORUS CLEAN GUITAR 2": "guitar_clean",
    "WAH CLEAN GUITAR": "guitar_clean",
    "CRUNCH ELEC.GUITAR 1": "guitar_drive",
    "CRUNCH ELEC.GUITAR 2": "guitar_drive",
    "CRUNCH ELEC.GUITAR 3": "guitar_drive",
    "CHORUS CRUNCH GUITAR": "guitar_drive",
    "MUTE GUITAR": "guitar_mute",
    "CRUNCH MUTE GUITAR": "guitar_drive",
    "OVERDRIVE MUTE GT": "guitar_drive",
    "PHASER MUTE GUITAR": "guitar_mute",
    "AMBIENT MUTE GUITAR": "guitar_mute",
    "HUM BLUES GUITAR": "guitar_drive",
    "OVERDRIVE GUITAR 1": "guitar_drive",
    "OVERDRIVE GUITAR 2": "guitar_drive",
    "LFO WAH OD GUITAR": "guitar_drive",
    "WAH OD GUITAR": "guitar_drive",
    "CRY OD GUITAR": "guitar_drive",
    "FLANGER OD GUITAR": "guitar_drive",
    "DISTORTION GUITAR 2": "guitar_dist",
    "DISTORTION GUITAR 3": "guitar_dist",
    "DISTORTION GUITAR 4": "guitar_dist",
    "WAH DIST GUITAR": "guitar_dist",
    "PHASER DRIVE GUITAR": "guitar_dist",
    "VINTAGE OD GUITAR": "guitar_drive",
    "AMP GUITAR 1": "guitar_drive",
    "AMP GUITAR 2": "guitar_drive",
    "METAL AMBIENT GUITAR": "guitar_dist",
    "FRONT DRIVE GUITAR": "guitar_dist",
    "UPPER OCT GUITAR": "guitar_drive",
    "C+R CRUNCH GUITAR": "guitar_drive",
    "OCT METAL GUITAR": "guitar_dist",
    "TALK GUITAR UUH-WAH": "guitar_talk",
    "TALK GUITAR DOO-CHU": "guitar_talk",
    "FEEDBACK GUITAR": "guitar_dist",
    "GUITAR SYNTH": "guitar_synth",
    "VERSATILE SINGLE COIL E.GUITAR": "guitar_clean",
    "ACOUSTIC BASS 1": "bass",
    "ACOUSTIC BASS 2": "bass",
    "RIDE BASS": "bass",
    "FINGERED BASS 1": "bass",
    "FINGERED BASS 2": "bass",
    "FINGERED BASS VELO.SLAP 1": "bass",
    "FINGERED BASS VELO.SLAP 2": "bass",
    "SLAP BASS 1": "bass",
    "FINGER SLAP BASS 1": "bass",
    "CHORUS FINGERED BASS 1": "bass",
    "PHASER FINGERED BASS": "bass",
    "AMP FINGERED BASS": "bass",
    "WAH FINGERED BASS 1": "bass",
    "WAH SLAP BASS 1": "bass",
    "FINGERED BASS 3": "bass",
    "FINGERED BASS 4": "bass",
    "FINGERED BASS 5": "bass",
    "FINGERED BASS 6": "bass",
    "FINGERED BASS 7": "bass",
    "CHORUS FINGERED BASS 2": "bass",
    "WAH FINGERED BASS 2": "bass",
    "PICKED BASS 1": "bass",
    "PICKED BASS 2": "bass",
    "MUTE PICKED BASS": "bass",
    "SLAP BASS 2": "bass",
    "SLAP BASS 3": "bass",
    "CHORUS SLAP BASS": "bass",
    "AMP SLAP BASS": "bass",
    "WAH SLAP BASS 2": "bass",
    "FRETLESS BASS": "bass",
    "CHORUS FRETLESS BASS": "bass",
    "AMP FRETLESS BASS": "bass",
    "FINGER SLAP BASS 2": "bass",
    "FINGER SLAP BASS 3": "bass",
    "VERSATILE ELECTRIC BASS 1": "bass",
    "VERSATILE ELECTRIC BASS 2": "bass",
    "SYNTH-BASS 1": "bass_synth",
    "SYNTH-BASS 2": "bass_synth",
    "SYNTH-BASS 3": "bass_synth",
    "SYNTH-BASS 4": "bass_synth",
    "SYNTH-BASS 5": "bass_synth",
    "SYNTH-BASS 6": "bass_synth",
    "SYNTH-BASS 7": "bass_synth",
    "SYNTH-BASS 8": "bass_synth",
    "SYNTH-BASS 9": "bass_synth",
    "SYNTH-BASS 10": "bass_synth",
    "SYNTH-BASS 11": "bass_synth",
    "SYNTH-BASS 12": "bass_synth",
    "SYNTH-BASS 13": "bass_synth",
    "ORGAN BASS": "bass",
    "SOLO VIOLIN": "strings_solo",
    "VIOLIN": "strings_solo",
    "SLOW VIOLIN": "strings_solo",
    "VIOLA": "strings_solo",
    "CELLO": "strings_solo",
    "SLOW CELLO": "strings_solo",
    "CONTRABASS": "strings_solo",
    "HARP 1": "harp",
    "HARP 2": "harp",
    "STEREO STRINGS": "strings_ens",
    "MELLOW STRINGS 1": "strings_ens",
    "MELLOW STRINGS 2": "strings_ens",
    "BRIGHT STRINGS 1": "strings_ens",
    "BRIGHT STRINGS 2": "strings_ens",
    "STRINGS": "strings_ens",
    "SLOW STEREO STRINGS": "strings_ens",
    "SLOW STRINGS 1": "strings_ens",
    "SLOW STRINGS 2": "strings_ens",
    "STRING ENSEMBLE": "strings_ens",
    "WARM STRINGS": "strings_ens",
    "PIZZICATO STRINGS": "pizz",
    "CHAMBER": "strings_ens",
    "OCTAVE STRINGS": "strings_ens",
    "ORCHESTRA HIT 1": "hit",
    "ORCHESTRA HIT 2": "hit",
    "ORCHESTRA HIT 3": "hit",
    "BRASS & STRINGS": "strings_ens",
    "VIOLIN SECTION": "strings_ens",
    "STRING QUARTET": "strings_ens",
    "HARP & STRINGS": "strings_ens",
    "SOLO TRUMPET": "brass_solo",
    "TRUMPET 1": "brass_solo",
    "TRUMPET 2": "brass_solo",
    "TRUMPET 3": "brass_solo",
    "MELLOW TRUMPET": "brass_solo",
    "MUTE TRUMPET": "brass_solo",
    "AMBIENT TRUMPET": "brass_solo",
    "FLUGELHORN": "brass_solo",
    "TROMBONE": "brass_solo",
    "JAZZ TROMBONE": "brass_solo",
    "FRENCH HORN": "brass_solo",
    "FRENCH HORN SECTION": "brass_ens",
    "TUBA": "brass_solo",
    "SYMPHONIC BRASS": "brass_ens",
    "STEREO BRASS": "brass_ens",
    "BRASS": "brass_ens",
    "BRASS SECTION 1": "brass_ens",
    "BRASS SECTION 2": "brass_ens",
    "BRASS SECTION 3": "brass_ens",
    "AMBIENT BRASS": "brass_ens",
    "BIG BAND BRASS": "brass_ens",
    "HARD BRASS": "brass_hard",
    "BRASS SFZ": "brass_ens",
    "TRUMPET & TROMBONE & SAX": "brass_ens",
    "BRASS VELO.FALL": "brass_ens",
    "BRASS VELO.SHAKE": "brass_ens",
    "BRASS VELO.GLISSANDO": "brass_ens",
    "VERSATILE BRASS 1": "brass_ens",
    "VERSATILE BRASS 2": "brass_ens",
    "SYNTH-BRASS 1": "synth_brass",
    "SYNTH-BRASS STAB": "synth_brass",
    "SYNTH-BRASS 2": "synth_brass",
    "SYNTH-BRASS 3": "synth_brass",
    "SYNTH-BRASS 4": "synth_brass",
    "SYNTH-BRASS 5": "synth_brass",
    "WARM SYNTH-BRASS 1": "synth_brass",
    "WARM SYNTH-BRASS 2": "synth_brass",
    "ANALOG SYNTH-BRASS": "synth_brass",
    "80'S SYNTH-BRASS": "synth_brass",
    "TRANCE BRASS": "edm",
    "SOLO TENOR SAX 1": "sax",
    "SOLO TENOR SAX 2": "sax",
    "SOLO ALTO SAX": "sax",
    "VELO.ALTO SAX": "sax",
    "BREATHY ALTO SAX": "sax",
    "SOLO SOPRANO SAX 1": "sax",
    "SOLO SOPRANO SAX 2": "sax",
    "VELO.SOPRANO SAX": "sax",
    "BREATHY S.SAX": "sax",
    "ALTO SAX GROWL": "sax",
    "ALTO SAX 1": "sax",
    "ALTO SAX 2": "sax",
    "TENOR SAX": "sax",
    "BREATHY TENOR SAX": "sax",
    "SOPRANO SAX 1": "sax",
    "SOPRANO SAX 2": "sax",
    "BARITONE SAX": "sax",
    "AMBIENT SAX 1": "sax",
    "AMBIENT SAX 2": "sax",
    "HARD ALTO SAX": "sax",
    "TENOR SAXYS": "sax",
    "SAX SECTION 1": "sax",
    "SAX SECTION 2": "sax",
    "SOLO OBOE": "reed",
    "SOLO BASSOON": "reed",
    "CLARINET": "reed",
    "VELO.CLARINET": "reed",
    "OBOE": "reed",
    "ENGLISH HORN": "reed",
    "BASSOON": "reed",
    "SOLO FLUTE 1": "flute",
    "SOLO FLUTE 2": "flute",
    "FLUTE 1": "flute",
    "FLUTE 2": "flute",
    "JAZZ FLUTE 1": "flute",
    "JAZZ FLUTE 2": "flute",
    "PICCOLO": "flute",
    "RECORDER": "flute",
    "PAN FLUTE 1": "flute",
    "PAN FLUTE 2": "flute",
    "BOTTLE BLOW": "flute",
    "WHISTLE": "flute",
    "OCARINA": "flute",
    "SHAKUHACHI": "flute",
    "PIPE SECTION": "flute",
    "FLUTE & OBOE": "reed",
    "TAPE FLUTE 1": "flute",
    "TAPE FLUTE 2": "flute",
    "SAW LEAD 1": "synth_lead",
    "AMP SAW LEAD": "synth_lead",
    "DRIVE SAW LEAD": "synth_lead",
    "SUPER SAW LEAD 1": "synth_lead",
    "SUPER SAW LEAD 2": "synth_lead",
    "TRANCE POLY LEAD": "edm",
    "TRANCE PLUCK": "pluck",
    "PROGRESSIVE PLUCK": "pluck",
    "SAW PLUCK": "pluck",
    "DIRTY PLUCK": "pluck",
    "POP LEAD": "synth_lead",
    "HOUSE CHORD SYNTH": "synth_lead",
    "POPULAR PLUCK 1": "pluck",
    "POPULAR PLUCK 2": "pluck",
    "VOCAL CHOP SYNTH 1": "synth_lead",
    "VOCAL CHOP SYNTH 2": "synth_lead",
    "DSP MODULATED SYNTH 1": "synth_lead",
    "DSP MODULATED SYNTH 2": "synth_lead",
    "DSP MODULATED SYNTH 3": "synth_lead",
    "X SYNTH LEAD 1": "synth_lead",
    "X SYNTH LEAD 2": "synth_lead",
    "X SYNTH LEAD 3": "synth_lead",
    "X SYNTH LEAD 4": "synth_lead",
    "X SYNTH LEAD 5": "synth_lead",
    "X SYNTH LEAD 6": "synth_lead",
    "VA SYNTH 1": "synth_lead",
    "VA SYNTH 2": "synth_lead",
    "VA SYNTH 3": "synth_lead",
    "VA SYNTH SEQ-BASS 1": "seq_bass",
    "VA SYNTH SEQ-BASS 2": "seq_bass",
    "VA SYNTH SEQ-BASS 3": "seq_bass",
    "VA SYNTH SEQUENCE 1": "synth_lead",
    "VA SYNTH SEQUENCE 2": "synth_lead",
    "SAW LEAD 2": "synth_lead",
    "SAW LEAD 3": "synth_lead",
    "SAW LEAD 4": "synth_lead",
    "MELLOW SAW LEAD": "synth_lead",
    "PULSE SAW LEAD": "synth_lead",
    "TRANCE LEAD": "edm",
    "SS LEAD": "synth_lead",
    "SQUARE LEAD 1": "synth_lead",
    "SQUARE LEAD 2": "synth_lead",
    "SLOW SQUARE LEAD": "synth_lead",
    "PHASER SQUARE LEAD": "synth_lead",
    "PULSE LEAD 1": "synth_lead",
    "PULSE LEAD 2": "synth_lead",
    "SQUARE PULSE LEAD": "synth_lead",
    "SINE LEAD": "lead_soft",
    "VELO.SINE LEAD": "lead_soft",
    "SYNTH SEQUENCE": "synth_lead",
    "SEQUENCE SAW": "arp",
    "SEQUENCE SINE": "arp",
    "8BIT ARPEGGIO 1": "arp",
    "8BIT ARPEGGIO 2": "arp",
    "8BIT WAVE": "arp",
    "SAW ARPEGGIO 1": "arp",
    "SAW ARPEGGIO 2": "arp",
    "DSP MODULATED LEAD 1": "synth_lead",
    "DSP MODULATED LEAD 2": "synth_lead",
    "DSP MODULATED LEAD 3": "synth_lead",
    "VENT LEAD": "synth_lead",
    "CHURCH LEAD": "voice",
    "DOUBLE VOICE LEAD": "voice",
    "SYNTH-VOICE LEAD": "voice",
    "FIFTH LEAD": "synth_lead",
    "FIFTH SAW LEAD": "synth_lead",
    "FIFTH SQUARE LEAD": "synth_lead",
    "FOURTH LEAD": "synth_lead",
    "SEVENTH SEQUENCE": "arp",
    "BASS+LEAD": "bass_synth",
    "SYNTH-BASS+LEAD": "bass_synth",
    "REED LEAD": "synth_lead",
    "G FUNK LEAD": "synth_lead",
    "HOP LEAD": "synth_lead",
    "HIP LEAD": "synth_lead",
    "WIRE LEAD": "synth_lead",
    "FIRE WIRE": "synth_lead",
    "SYNTH-STRINGS 1": "pad_strings",
    "SYNTH-STRINGS 2": "pad_strings",
    "SYNTH-STRINGS 3": "pad_strings",
    "PROGRESSIVE VOICE": "voice",
    "SUPER SAW PAD": "pad_saw",
    "OLD TAPE PAD": "synth_pad",
    "SOUND TRACK 1": "synth_pad",
    "FANTASIA": "synth_pad",
    "XENON PAD": "synth_pad",
    "HOUSE CHORD PAD": "synth_pad",
    "MAGNI SYNTH PAD": "synth_pad",
    "ADVANCED PAD 1": "synth_pad",
    "ADVANCED PAD 2": "synth_pad",
    "DSP MODULATED PAD 1": "synth_pad",
    "DSP MODULATED PAD 2": "synth_pad",
    "DSP MODULATED PAD 3": "synth_pad",
    "X SYNTH PAD 1": "synth_pad",
    "X SYNTH PAD 2": "synth_pad",
    "X SYNTH PAD 3": "synth_pad",
    "SYNTH-STRINGS 4": "pad_strings",
    "SYNTH-STRINGS 5": "pad_strings",
    "SYNTH-STRINGS 6": "pad_strings",
    "70'S SYNTH-STR.1": "pad_strings",
    "70'S SYNTH-STR.2": "pad_strings",
    "80'S SYNTH-STR.1": "pad_strings",
    "80'S SYNTH-STR.2": "pad_strings",
    "DIGITAL SYNTH-STR.1": "pad_strings",
    "DIGITAL SYNTH-STR.2": "pad_strings",
    "FAST SYNTH-STRINGS": "pad_strings_fast",
    "SLOW SYNTH-STRINGS": "pad_strings",
    "OCTAVE SYNTH-STRINGS": "pad_strings",
    "FANTASY": "synth_pad",
    "NEW AGE": "synth_pad",
    "WARM PAD": "synth_pad",
    "FAT SAW PAD": "pad_saw",
    "SOFT PAD": "synth_pad",
    "POLYSYNTH PAD": "synth_pad",
    "SYNTH-PAD": "synth_pad",
    "VA SYNTH-PAD": "synth_pad",
    "POLY SAW": "pad_saw",
    "BRIGHT SAW PAD 1": "pad_saw",
    "BRIGHT SAW PAD 2": "pad_saw",
    "GLASS PAD": "synth_pad",
    "BOTTLE PAD": "synth_pad",
    "ETHNIC PAD": "synth_pad",
    "SWEEP PAD": "synth_pad",
    "WOOD PAD": "synth_pad",
    "SOUND TRACK 2": "synth_pad",
    "VIBRAPHONE BELL": "mallet",
    "ATMOSPHERE PAD": "synth_pad",
    "STEEL PAD": "synth_pad",
    "BRIGHTNESS": "synth_pad",
    "BRIGHT BELL PAD": "pad_glass",
    "SPACE PAD": "synth_pad",
    "EDM PAD": "edm",
    "VOCODER": "vocoder",
    "SYNTH CHOIR": "voice",
    "DSP MODULATED VOICE 1": "voice",
    "DSP MODULATED VOICE 2": "voice",
    "DSP MODULATED VOICE 3": "voice",
    "CHOIR AAHS": "voice",
    "STRINGS VOICE": "strings_ens",
    "SLOW CHOIR": "voice",
    "VOICE DOO": "voice",
    "VOICE UUH": "voice",
    "SYNTH-VOICE 1": "voice",
    "SYNTH-VOICE 2": "voice",
    "VOICE ENSEMBLE": "voice",
    "SYNTH-VOICE PAD": "voice",
    "WARM VOX": "voice",
    "SPACE CHOIR": "voice",
    "STAR VOICE": "voice",
    "ECHO VOICE": "voice",
    "EDM KICK & BASS": "bass_synth",
    "EDM LEAD SYNTH": "edm",
    "EDM PER SYNTH": "edm",
    "EDM LAZER 1": "edm",
    "EDM LAZER 2": "edm",
    "EDM THEME SYNTH 1": "edm",
    "EDM THEME SYNTH 2": "edm",
    "EDM THEME HIT": "edm",
    "EDM BRASS HIT": "edm",
    "EDM BASS": "bass_synth",
    "EDM SE BEND": "edm",
    "EDM SE VOX SYNTH": "edm",
    "EDM SE WHITE": "edm",
    "EDM SE": "edm",
    "VL-TONE": "generic",
    "CT E.PIANO": "ep",
    "CT HARP": "harp",
    "CZ BASS": "bass_synth",
    "CZ TRUMPET": "synth_brass",
    "CZ VIOLIN": "synth_strings",
    "CZ PIANO": "ep",
    "CZ GUITAR": "guitar_clean",
    "CZ LEAD 1": "synth_lead",
    "CZ LEAD 2": "synth_lead",
    "VZ SEEGOD": "synth_lead",
    "VZ BRASS": "synth_brass",
    "VZ BASS": "bass_synth",
    "VZ HARP": "harp",
    "VZ LEAD 1": "synth_lead",
    "VZ LEAD 2": "synth_lead",
    "SITAR 1": "ethnic_pluck",
    "SITAR 2": "ethnic_pluck",
    "SITAR 3": "ethnic_pluck",
    "SITAR PAD": "ethnic_pluck",
    "TANPURA 1": "ethnic_pluck",
    "TANPURA 2": "ethnic_pluck",
    "HARMONIUM 1": "harmonium",
    "HARMONIUM 2": "harmonium",
    "SANTUR 1": "dulcimer",
    "SANTUR 2": "dulcimer",
    "SAROD 1": "ethnic_string",
    "SAROD 2": "ethnic_string",
    "SARANGI 1": "strings_solo",
    "SARANGI 2": "strings_solo",
    "VEENA 1": "ethnic_string",
    "VEENA 2": "ethnic_string",
    "SHANAI": "ethnic_reed",
    "BANSURI": "ethnic_flute",
    "PUNGI": "ethnic_reed",
    "TABLA": "ethnic_perc",
    "ANGKLUNG TREM.": "ethnic_perc",
    "GENDER": "ethnic_perc",
    "CAK": "ethnic_perc",
    "CUK": "ethnic_perc",
    "CELLO FINGERED": "pizz",
    "SASANDO": "ethnic_perc",
    "SHORT SULING": "ethnic_flute",
    "SULING BAMBOO 1": "ethnic_flute",
    "SALUANG": "ethnic_flute",
    "SULING BAMBOO 2": "ethnic_flute",
    "OUD 1": "ethnic_string",
    "OUD 2": "ethnic_string",
    "SAZ": "ethnic_string",
    "KANUN 1": "ethnic_string",
    "KANUN 2": "ethnic_string",
    "BOUZOUKI": "ethnic_pluck",
    "RABAB": "ethnic_string",
    "KEMENCHE": "strings_solo",
    "NEY 1": "ethnic_flute",
    "NEY 2": "ethnic_flute",
    "ZURNA": "ethnic_reed",
    "ARABIC ORGAN": "organ",
    "ARABIC STRINGS": "strings_ens",
    "ER HU 1": "strings_solo",
    "ER HU 2": "strings_solo",
    "ER HU 3": "strings_solo",
    "ER HU 4": "strings_solo",
    "YANG QIN 1": "dulcimer",
    "YANG QIN 2": "dulcimer",
    "YANG QIN 3": "dulcimer",
    "ZHENG 1": "ethnic_pluck",
    "ZHENG 2": "ethnic_pluck",
    "PI PA 1": "ethnic_pluck",
    "PI PA 2": "ethnic_pluck",
    "PI PA 3": "ethnic_pluck",
    "CHINESE HARP": "ethnic_pluck",
    "DI ZI 1": "ethnic_flute",
    "DI ZI 2": "ethnic_flute",
    "XIAO": "ethnic_flute",
    "SHENG 1": "ethnic_reed",
    "SHENG 2": "ethnic_reed",
    "SUO NA 1": "ethnic_reed",
    "SUO NA 2": "ethnic_reed",
    "CAVAQUINHO": "ethnic_pluck",
    "VIOLA CAIPIRA": "ethnic_string",
    "BERIMBAU": "ethnic_perc",
    "PANDEIRO": "ethnic_perc",
    "BANJO": "folk_pluck",
    "MUTE BANJO": "folk_pluck",
    "STEEL DRUMS": "mallet",
    "FIDDLE 1": "strings_solo",
    "SHAMISEN": "folk_pluck",
    "KOTO": "folk_pluck",
    "THUMB PIANO": "mallet",
    "BAGPIPE": "bagpipe",
    "FIDDLE 2": "strings_solo",
    "CAJON": "ethnic_perc",
    "GM PIANO 1": "piano",
    "GM PIANO 2": "piano",
    "GM ELEC.GRAND PIANO": "piano",
    "GM HONKY-TONK": "piano",
    "GM E.PIANO 1": "ep",
    "GM E.PIANO 2": "ep",
    "GM HARPSICHORD": "harpsi",
    "GM CLAVI": "clav",
    "GM CELESTA": "mallet",
    "GM GLOCKENSPIEL": "mallet",
    "GM MUSIC BOX": "mallet",
    "GM VIBRAPHONE": "mallet",
    "GM MARIMBA": "mallet",
    "GM XYLOPHONE": "mallet",
    "GM TUBULAR BELL": "bell",
    "GM DULCIMER": "dulcimer",
    "GM ORGAN 1": "organ",
    "GM ORGAN 2": "organ",
    "GM ORGAN 3": "organ",
    "GM PIPE ORGAN": "organ_pipe",
    "GM REED ORGAN": "harmonium",
    "GM ACCORDION": "accordion",
    "GM HARMONICA": "harmonica",
    "GM BANDONEON": "accordion",
    "GM NYLON STR.GUITAR": "guitar_acoustic",
    "GM STEEL STR.GUITAR": "guitar_acoustic",
    "GM JAZZ GUITAR": "guitar_jazz",
    "GM CLEAN GUITAR": "guitar_clean",
    "GM MUTE GUITAR": "guitar_mute",
    "GM OVERDRIVE GT": "guitar_drive",
    "GM DISTORTION GT": "guitar_dist",
    "GM GT HARMONICS": "guitar_drive",
    "GM ACOUSTIC BASS": "bass",
    "GM FINGERED BASS": "bass",
    "GM PICKED BASS": "bass",
    "GM FRETLESS BASS": "bass",
    "GM SLAP BASS 1": "bass_slap",
    "GM SLAP BASS 2": "bass_slap",
    "GM SYNTH-BASS 1": "bass_synth",
    "GM SYNTH-BASS 2": "bass_synth",
    "GM VIOLIN": "strings_solo",
    "GM VIOLA": "strings_solo",
    "GM CELLO": "strings_solo",
    "GM CONTRABASS": "strings_solo",
    "GM TREMOLO STRINGS": "strings_solo",
    "GM PIZZICATO": "pizz",
    "GM HARP": "harp",
    "GM TIMPANI": "ethnic_perc",
    "GM STRINGS 1": "strings_ens",
    "GM STRINGS 2": "strings_ens",
    "GM SYNTH-STRINGS 1": "synth_strings",
    "GM SYNTH-STRINGS 2": "synth_strings",
    "GM CHOIR AAHS": "voice",
    "GM VOICE DOO": "voice",
    "GM SYNTH-VOICE": "voice",
    "GM ORCHESTRA HIT": "hit",
    "GM TRUMPET": "brass_solo",
    "GM TROMBONE": "brass_solo",
    "GM TUBA": "brass_solo",
    "GM MUTE TRUMPET": "brass_solo",
    "GM FRENCH HORN": "brass_solo",
    "GM BRASS": "brass_ens",
    "GM SYNTH-BRASS 1": "synth_brass",
    "GM SYNTH-BRASS 2": "synth_brass",
    "GM SOPRANO SAX": "sax",
    "GM ALTO SAX": "sax",
    "GM TENOR SAX": "sax",
    "GM BARITONE SAX": "sax",
    "GM OBOE": "reed",
    "GM ENGLISH HORN": "reed",
    "GM BASSOON": "reed",
    "GM CLARINET": "reed",
    "GM PICCOLO": "flute",
    "GM FLUTE": "flute",
    "GM RECORDER": "flute",
    "GM PAN FLUTE": "flute",
    "GM BOTTLE BLOW": "flute",
    "GM SHAKUHACHI": "flute",
    "GM WHISTLE": "flute",
    "GM OCARINA": "flute",
    "GM SQUARE LEAD": "synth_lead",
    "GM SAW LEAD": "synth_lead",
    "GM CALLIOPE": "lead_soft",
    "GM CHIFF LEAD": "lead_soft",
    "GM CHARANG": "synth_lead",
    "GM VOICE LEAD": "synth_lead",
    "GM FIFTH LEAD": "synth_lead",
    "GM BASS+LEAD": "bass_synth",
    "GM FANTASY": "synth_pad",
    "GM WARM PAD": "synth_pad",
    "GM POLYSYNTH": "synth_pad",
    "GM SPACE CHOIR": "voice",
    "GM BOWED GLASS": "pad_glass",
    "GM METAL PAD": "pad_glass",
    "GM HALO PAD": "synth_pad",
    "GM SWEEP PAD": "synth_pad",
    "GM RAIN DROP": "pad_glass",
    "GM SOUND TRACK": "synth_pad",
    "GM CRYSTAL": "pad_glass",
    "GM ATMOSPHERE": "synth_pad",
    "GM BRIGHTNESS": "synth_pad",
    "GM GOBLINS": "synth_pad",
    "GM ECHOES": "synth_pad",
    "GM SF": "sfx",
    "GM SITAR": "folk_pluck",
    "GM BANJO": "folk_pluck",
    "GM SHAMISEN": "folk_pluck",
    "GM KOTO": "folk_pluck",
    "GM THUMB PIANO": "mallet",
    "GM BAGPIPE": "bagpipe",
    "GM FIDDLE": "strings_solo",
    "GM SHANAI": "ethnic_reed",
    "GM TINKLE BELL": "bell",
    "GM AGOGO": "ethnic_perc",
    "GM STEEL DRUMS": "mallet",
    "GM WOOD BLOCK": "ethnic_perc",
    "GM TAIKO": "ethnic_perc",
    "GM MELODIC TOM": "ethnic_perc",
    "GM SYNTH-DRUM": "ethnic_perc",
    "GM REVERSE CYMBAL": "ethnic_perc",
    "GM GT FRET NOISE": "ethnic_perc",
    "GM BREATH NOISE": "ethnic_perc",
    "GM SEASHORE": "sfx",
    "GM BIRD": "sfx",
    "GM TELEPHONE": "sfx",
    "GM HELICOPTER": "sfx",
    "GM APPLAUSE": "sfx",
    "GM GUNSHOT": "sfx",
};

const clampCC = (v, a, b) => Math.max(a, Math.min(b, v));

// ----------------------------------------------------------------------
//  REALISM GUARDS (v301)
//  CC71/73/74/76/77/78 are RELATIVE on the CT-S500 (64 = the tone's own design,
//  MIDI Implementation tabla 14.4), so every deviation is added on top of what
//  Casio already tuned. Sends 91/93/94 are absolute. Each role belongs to a
//  family with hard limits, so no profile (and no environment) can push a
//  family outside what is musically believable:
//   - acoustic samples (piano, guitar, bass...): almost no filter/attack change
//   - sustained (strings, brass, winds, choir): no delay, almost no chorus,
//     moderate reverb -- echoes and chorus smear sustained notes
//   - pads: wide envelope/filter, some chorus, still no delay
//   - synth / lead: filter and short delay allowed
// ----------------------------------------------------------------------
const ROLE_CLASS = {};
[ ['natural',   'piano guitar_acoustic guitar_12str guitar_jazz ethnic_string'],
  // Electric pianos (tine/reed): a fairly deep chorus is the classic treatment, so it gets more chorus than acoustic sounds.
  ['ep',        'ep'],
  // Short, percussive sounds: no chorus (it smears the transient) and almost no filter/attack change.
  ['plucked',   'harpsi clav mallet bell dulcimer harp pizz guitar_mute folk_pluck ethnic_pluck ethnic_perc'],
  // Low register: reverb and chorus on a bass muddy the low end and the kick/pedal of the band.
  ['bass',      'bass bass_slap bass_synth seq_bass'],
  ['sustained', 'strings_solo strings_ens brass_solo brass_ens brass_hard synth_brass sax reed flute organ_pipe accordion harmonica harmonium bagpipe voice ethnic_flute ethnic_reed'],
  ['organ',     'organ'],
  ['pad',       'piano_pad synth_strings pad_strings pad_strings_fast pad_saw pad_glass synth_pad guitar_pad'],
  ['synth',     'guitar_clean guitar_drive guitar_dist guitar_synth guitar_talk edm hit sfx generic vocoder'],
  ['lead',      'synth_lead lead_soft pluck arp']
].forEach(([cls, names]) => names.split(' ').forEach(n => { ROLE_CLASS[n] = cls; }));

// d74/d71/d73/dv: max deviation from 64 (cutoff, resonance, attack, vibrato). The CCs are RELATIVE to
// each tone's own design, so acoustic families stay close to neutral and only pads/synths may move far.
// r/ch/dl: [min,max] for reverb / chorus / delay sends. hall: how much of the Hall reverb boost applies
// (a bass should not get a hall tail). live: multiplier of the reverb in Live.
const CLASS_LIMITS = {
    natural:   { d74: 3,  d71: 2, d73: 3,  dv: 2,  r: [8, 34],  ch: [0, 6],  dl: [0, 0], hall: 1,   live: 0.7 },
    ep:        { d74: 3,  d71: 2, d73: 3,  dv: 2,  r: [8, 34],  ch: [0, 12], dl: [0, 0], hall: 1,   live: 0.7 },
    plucked:   { d74: 3,  d71: 2, d73: 3,  dv: 2,  r: [8, 32],  ch: [0, 2],  dl: [0, 0], hall: 1,   live: 0.7 },
    bass:      { d74: 3,  d71: 2, d73: 4,  dv: 2,  r: [4, 10],  ch: [0, 0],  dl: [0, 0], hall: 0.3, live: 0.5 },
    sustained: { d74: 5,  d71: 2, d73: 6,  dv: 4,  r: [14, 40], ch: [0, 4],  dl: [0, 0], hall: 1,   live: 0.7 },
    organ:     { d74: 4,  d71: 2, d73: 4,  dv: 4,  r: [14, 40], ch: [0, 16], dl: [0, 0], hall: 0.8, live: 0.7 },
    pad:       { d74: 10, d71: 5, d73: 10, dv: 6,  r: [20, 50], ch: [0, 14], dl: [0, 0], hall: 0.8, live: 0.7 },
    synth:     { d74: 10, d71: 5, d73: 10, dv: 4,  r: [8, 30],  ch: [0, 18], dl: [0, 8], hall: 0.8, live: 0.7 },
    lead:      { d74: 10, d71: 5, d73: 10, dv: 4,  r: [10, 32], ch: [0, 16], dl: [0, 12], hall: 0.8, live: 0.7 }
};

// Environments only move the room (reverb / chorus). Cutoff, attack, vibrato and
// delay are never touched by the environment. Hall may exceed the family reverb
// ceiling (+12 x the class hall factor) -- that is the whole point of a hall, but
// never for the bass.
function shapeProfile(role, S, env) {
    const L = CLASS_LIMITS[ROLE_CLASS[role] || 'natural'];
    const dev = (v, d) => 64 + clampCC((v === undefined ? 64 : v) - 64, -d, d);
    let rev = S[91], cho = S[93], revMax = L.r[1];
    if (env === 'Live')      { rev = Math.round(rev * L.live); }
    else if (env === 'Hall') { rev = rev + Math.round(14 * L.hall); revMax += Math.round(12 * L.hall); }
    else if (env === 'Jazz') { rev = rev + 4; cho = Math.round(cho * 0.5); }
    return {
        74: dev(S[74], L.d74), 71: dev(S[71], L.d71), 73: dev(S[73], L.d73),
        76: dev(S[76], L.dv),  77: dev(S[77], L.dv),  78: dev(S[78], L.dv),
        91: clampCC(rev, L.r[0], revMax),
        93: clampCC(cho, L.ch[0], L.ch[1]),
        94: clampCC(S[94], L.dl[0], L.dl[1])
    };
}

// BYPASS EQ: every relative CC at its neutral (64), sends at the GM defaults
// (reverb 40, chorus 0, delay 0) -- to A/B a tone with and without any profile.
let eqBypass = false;
// Last CC values sent by applySmartProfile per part. Env/bypass changes send only the diff: a
// ~19-CC burst per part makes the CT-S500 reset its controllers (cuts a held sustain).
const _sentProfile = { U1: {}, U2: {}, L: {} };
function invalidateSentProfile(part) { if (part) _sentProfile[part] = {}; else { _sentProfile.U1 = {}; _sentProfile.U2 = {}; _sentProfile.L = {}; } }
try { eqBypass = localStorage.getItem('casioEqBypass') === '1'; } catch (e) {}
// CCs a profile owns. In BYPASS none of them is sent: the Casio resets exactly these (cutoff, resonance,
// attack, release, vibrato, reverb/chorus/delay sends...) to the TONE's recommended values on every tone
// change (User's Guide ES-63), so "no profile" = the keyboard's own design, not a made-up neutral.
const PROFILE_CCS = new Set([74, 71, 73, 76, 77, 78, 91, 93, 94]);
const BYPASS_PROFILE = { 74: 64, 71: 64, 73: 64, 76: 64, 77: 64, 78: 64, 91: 40, 93: 0, 94: 0 };

// ======================================================================
//  TONE + ENVIRONMENT PRESET RESOLVER
// ======================================================================
function getToneEnvPreset(tone, cat, env) {
    if (eqBypass) return { ...BYPASS_PROFILE };
    if (Virtual.isVirtual(tone?.id)) {
        const role = Virtual.roleOf ? Virtual.roleOf(tone.id) : 'generic';
        const rev = shapeProfile(role, ROLES[role] || ROLES.generic, env || 'Studio')[91];
        return { ...BYPASS_PROFILE, 91: rev };
    }
    const name = (tone && (tone.name || tone.text) || '').toUpperCase().trim();
    const c = (cat || (tone && tone.category) || 'PIANO').toUpperCase().trim();
    const role = TONE_ROLE[name] || CAT_ROLE[c] || 'generic';
    return shapeProfile(role, ROLES[role] || ROLES.generic, env || 'Studio');
}

// ----------------------------------------------------------------------
//  VOLUME HIERARCHY (v330): U1/U2/L no longer all sit at CC7 = 100.
//  Each part's tone has a role class; supporting classes get a penalty and the
//  mix is normalised so the LOUDEST role among the three parts stays at 100
//  (three pads together, or a lone pad, remain at 100 -- no global level drop).
//  Penalties are a starting point to be tuned by ear (docs/PLAN.md 2.0 C1).
// ----------------------------------------------------------------------
const MIX_PENALTY = { pad: 22, sustained: 12 };   // every other class = 0 (main voice)
// A part whose volume the user moved by hand is left alone until ITS OWN tone changes again.
const volManual = { U1: false, U2: false, L: false };
function syncMixerVolume(part, v) {
    Mixer.refresh();
}
function showVolume(part, v) {
    syncMixerVolume(part, v);
    if (activePart !== part) return;
    eqDom(7).faders.forEach(f => { f.value = v; });
    eqDom(7).vals.forEach(el => { el.innerText = formatVal('Volume', v); });
}
// Every hand-made volume change (EQ fader, mixer slider, the keyboard itself) goes through here.
function markVolumeManual(part, v) {
    volManual[part] = true;
    showVolume(part, v);
}
const MIX_SOLO_ROLES = new Set(['brass_solo', 'sax', 'reed', 'flute', 'strings_solo', 'ethnic_flute', 'ethnic_reed']);
const MIX_NAME_OVERRIDE = { 'EDM PAD': 22, 'SYNTH-VOICE PAD': 22, 'ORGAN PAD': 22,
    'DSP MODULATED VOICE 1': 12, 'DSP MODULATED VOICE 2': 12, 'DSP MODULATED VOICE 3': 12,
    // v333 line-by-line review of the 764 tones:
    'GM TREMOLO STRINGS': 12,                                   // an ensemble, filed as a solo string
    'VOICE PIANO': 0, 'CZ TRUMPET': 0,                           // a piano with voices / a trumpet lead
    'THEATER ORGAN': 0, 'ORGAN FLUTE': 0, 'PUFF ORGAN': 0, 'REED ORGAN': 0,   // keyboard organs inside ELEC.ORGAN, like the other 33
    'TANPURA 1': 12, 'TANPURA 2': 12 };                          // drone: it accompanies, never leads
function partMixPenalty(part) {
    const tone = currentTone[part];
    if (Virtual.isVirtual(tone?.id)) return MIX_PENALTY[Virtual.family(tone.id)] || 0;
    const name = (tone && (tone.name || tone.text) || '').toUpperCase().trim();
    const c = ((tone && tone.category) || activeCategories[part] || 'PIANO').toUpperCase().trim();
    const role = TONE_ROLE[name] || CAT_ROLE[c] || 'generic';
    const cls = ROLE_CLASS[role];
    // Detailed review of all 764 tones (v332):
    // 1. Tones whose role does not say what they are (a pad that is filed as mallet/edm, a voice pad as piano_pad).
    if (MIX_NAME_OVERRIDE[name] !== undefined) return MIX_NAME_OVERRIDE[name];
    // 2. Anything called LEAD is a main voice, even when its role is "voice" or a pad family.
    if (/LEAD/.test(name)) return 0;
    // 3. A piano / guitar WITH a pad layer, or a solo violin, is the main instrument, not a supporting pad.
    if (cls === 'pad') {
        return (role === 'piano_pad' || role === 'guitar_pad' || /PIANO|VIOLIN|GUITAR/.test(name)) ? 0 : MIX_PENALTY.pad;
    }
    // 4. Solo winds / brass / violin family carry the melody; only ensembles and sections support.
    if (cls === 'sustained') {
        if (MIX_SOLO_ROLES.has(role) && !/SECTION|ENSEMBLE|QUARTET|SAXYS/.test(name)) return 0;
        if (/HARMONICA|BANDONEON SOLO/.test(name)) return 0;
    }
    return MIX_PENALTY[cls] || 0;
}
// ----------------------------------------------------------------------
//  LAYERS TOGETHER (v430, docs/PLAN.md 4as). A mixed tone (a piano, guitar... with a pad inside) beside another
//  keyboard is one more piano: on the Casio STAGE PIANO + ADV PIANO PAD lost 7 dB on the low C. There it goes down to
//  the volume of a pad. And a layer that accompanies takes no late attack, no extra brightness and no more reverb
//  than the tone it accompanies. What was moved by hand, or came with a preset, is never touched.
// ----------------------------------------------------------------------
const MIXED_TONE = /(PIANO|GUITAR|VIBRAPHONE|MARIMBA|SITAR) PAD|^(STRINGS|MODULATED|VOICE|NEW AGE) PIANO$/;
const KEYBOARD_CLASSES = new Set(['natural', 'ep', 'plucked', 'organ']);
function layerInfo(part) {
    const tone = currentTone[part], virtual = Virtual.isVirtual(tone?.id);
    const name = (tone && (tone.name || tone.text) || '').toUpperCase().trim();
    const c = ((tone && tone.category) || activeCategories[part] || 'PIANO').toUpperCase().trim();
    const role = virtual ? (Virtual.roleOf ? Virtual.roleOf(tone.id) : 'generic') : TONE_ROLE[name] || CAT_ROLE[c] || 'generic';
    const cls = ROLE_CLASS[role], main = !!tone && partMixPenalty(part) === 0, mixed = main && !virtual && MIXED_TONE.test(name);
    return { part, virtual, main, mixed, bass: cls === 'bass', keyboard: main && !mixed && KEYBOARD_CLASSES.has(cls) && role !== 'ethnic_perc' };
}
// The layers this one accompanies: a mixed tone, another keyboard; strings, pads..., any main voice but a bass.
function layerLeads(part) {
    const me = layerInfo(part), others = ['U1', 'U2', 'L'].filter(p => p !== part).map(layerInfo);
    if (me.mixed) return others.filter(o => o.keyboard);
    // A mixed tone that is itself accompanying a keyboard leads nobody: its reverb is not the one to follow.
    const lead = others.some(o => o.keyboard) ? others.filter(o => !o.mixed) : others;
    return me.main ? [] : lead.filter(o => o.main && !o.bass);
}
const LAYER_CCS = [74, 73, 91];
// The profile of the tone on this layer, next to the other two. Virtual tones have their own mix.
function layerProfile(part, cat = activeCategories[part]) {
    const own = getToneEnvPreset(currentTone[part], cat, currentEnv);
    if (eqBypass || Virtual.isVirtual(currentTone[part]?.id)) return own;
    const leads = layerLeads(part);
    if (!leads.length) return own;
    const room = Math.max(...leads.map(o => getToneEnvPreset(currentTone[o.part], activeCategories[o.part], currentEnv)[91]));
    return { ...own, 74: Math.min(own[74], 64), 73: Math.min(own[73], 64), 91: Math.min(own[91], room) };
}
// What the last profile put on those controls: a value that is still the same was not moved on the Casio.
const _layerAuto = { U1: {}, U2: {}, L: {} };
function noteLayerAuto(part, profile) { LAYER_CCS.forEach(cc => { _layerAuto[part][cc] = profile[cc]; }); }
// Another layer changed its tone: this one may accompany it now, or have stopped doing it.
function refreshLayerEQ(part) {
    const tone = currentTone[part];
    if (eqBypass || !tone || Virtual.isVirtual(tone.id)) return;
    const profile = layerProfile(part), kept = presetEQ[part]?.id === tone.id && presetEQ[part];
    const hand = { ...toneEQ[tone.id]?.[currentEnv], ...(kept && (kept.env === currentEnv ? kept.all : kept.hand)) };
    let moved = false;
    LAYER_CCS.forEach(cc => {
        if (hand[cc] !== undefined || eqState[part][cc] !== _layerAuto[part][cc] || profile[cc] === eqState[part][cc]) return;
        eqState[part][cc] = _layerAuto[part][cc] = profile[cc];
        sendCC(part, cc, profile[cc]);
        _sentProfile[part][cc] = profile[cc];
        moved = true;
    });
    if (moved && activePart === part) switchEQ(part);
}
function layerPenalty(part) {
    return layerInfo(part).mixed && layerLeads(part).length ? MIX_PENALTY.pad : partMixPenalty(part);
}
function mixVolume(part) {
    if (eqBypass) return 100;
    const pen = ['U1', 'U2', 'L'].map(layerPenalty);
    const min = Math.min(...pen);
    return clampCC(100 - (layerPenalty(part) - min), 0, 100);
}
// A tone change on one part moves the others' relative level: refresh their CC7 (only if it changed).
function applyMixHierarchy(except) {
    ['U1', 'U2', 'L'].forEach(p => {
        if (p === except) return;
        refreshLayerEQ(p);
        if (volManual[p]) return;
        const v = mixVolume(p);
        showVolume(p, v); // always repaint: the number on screen must be the real one
        if (eqState[p][7] === v) return;
        eqState[p][7] = v;
        sendCC(p, 7, v);
        _sentProfile[p][7] = v;
    });
}
// Startup and preset load select the tones without going through applySmartProfile: start from the
// hierarchy of those tones, not from the volume of whatever was loaded before.
function resetMixHierarchy() {
    ['U1', 'U2', 'L'].forEach(p => { volManual[p] = false; });
    applyMixHierarchy();
}

// The EQ a preset was loaded with, so that changing the Room does not lose it. In its own Room every value comes back; in
// another one, what was moved by hand stays and only reverb and chorus follow the Room. It ends with another tone.
const ROOM_CCS = new Set([91, 93]);
const presetEQ = { U1: null, U2: null, L: null };
function keepPresetEQ(part) {
    const tone = currentTone[part];
    presetEQ[part] = null;
    if (!tone || eqBypass) return;
    // A preset saved before v430 has the plain profile of its tone: that was not moved by hand either.
    const base = layerProfile(part), plain = getToneEnvPreset(tone, activeCategories[part], currentEnv), all = {}, hand = {};
    EQ_CONTROLS.forEach(({ cc, def }) => {
        if (cc === 7 || PERFORMANCE_CCS.has(cc)) return;
        all[cc] = eqState[part][cc] ?? def;
        if (!ROOM_CCS.has(cc) && Number(all[cc]) !== Number(base[cc] ?? def) && Number(all[cc]) !== Number(plain[cc] ?? def)) hand[cc] = all[cc];
    });
    presetEQ[part] = { id: tone.id, env: currentEnv, all, hand };
}

function applySmartProfile(part, category, onlyChanged) {
    if (category) activeCategories[part] = category;
    const cat = activeCategories[part];
    const manualVolume = volManual[part] ? eqState[part][7] : null; // survives environment / BYPASS changes

    // 1. Reset tone/env parameters to generic defaults -- skip live performance CCs
    EQ_CONTROLS.forEach(ctrl => {
        if (PERFORMANCE_CCS.has(ctrl.cc)) return;
        eqState[part][ctrl.cc] = ctrl.def;
    });

    // 2. Resolve Tone + Environment Profile
    const tone = currentTone[part];
    const toneId = tone?.id;
    const userOverride = !eqBypass && toneId != null && toneEQ[toneId]?.[currentEnv];
    
    // Fallback to rich Tone + Environment Preset Engine
    // A user override is a sparse diff on top of the base profile (legacy overrides are full
    // profiles and simply replace every CC, as before).
    const baseProfile = layerProfile(part, cat);
    noteLayerAuto(part, baseProfile);
    if (presetEQ[part] && presetEQ[part].id !== toneId) presetEQ[part] = null;
    const kept = !eqBypass && presetEQ[part];
    const profile = { ...baseProfile, ...userOverride, ...(kept && (kept.env === currentEnv ? kept.all : kept.hand)) };

    if (profile) {
        for (const [cc, val] of Object.entries(profile)) {
            if (PERFORMANCE_CCS.has(Number(cc))) continue;
            eqState[part][cc] = val;
        }
    }

    // 3. Part Mix Rules always applied -- CC7 is per-part balance, not per-tone character.
    //    Volume hierarchy: supporting roles (pad, sustained) sit below the main voice (see mixVolume).
    eqState[part][7] = manualVolume !== null ? manualVolume : mixVolume(part);
    syncMixerVolume(part, eqState[part][7]);

    // CC72 (Release) is never an EQ fader
    delete eqState[part][72]; delete eqState[part]['72'];

    // 4. Send to keyboard and update UI -- skip performance CCs
    if (activePart === part) beginEqProgrammatic();
    EQ_CONTROLS.forEach(ctrl => {
        if (PERFORMANCE_CCS.has(ctrl.cc)) return;
        const val = eqState[part][ctrl.cc];
        if (!(eqBypass && PROFILE_CCS.has(ctrl.cc) && !Virtual.owns(part)) && !(onlyChanged && _sentProfile[part][ctrl.cc] === val)) sendCC(part, ctrl.cc, val);
        _sentProfile[part][ctrl.cc] = val;
        if (activePart === part) {
            if (ctrl.type === 'switch') {
                eqDom(ctrl.cc).switches.forEach(btn => {
                    btn.innerText = val > 63 ? 'ON' : 'OFF';
                    btn.classList.toggle('sus-on', val > 63);
                });
            } else {
                eqDom(ctrl.cc).faders.forEach(f => {
                    f.value = val;
                });
                eqDom(ctrl.cc).vals.forEach(valEl => {
                    valEl.innerText = formatVal(ctrl.label, val);
                });
            }
        }
    });

    applyMixHierarchy(part);
}

// Per-CC DOM cache for the EQ widgets (M7): every profile change used to run ~40 document-wide
// querySelectorAll calls. The widgets are created once by buildEQ(), so the lookup is cached.
let _eqDomCache = null;
function eqDom(cc) {
    if (!_eqDomCache) _eqDomCache = new Map();
    let d = _eqDomCache.get(cc);
    if (!d) {
        d = {
            switches: Array.from(document.querySelectorAll('.eq-switch[data-cc="' + cc + '"]')),
            faders:   Array.from(document.querySelectorAll('.eq-fader[data-cc="' + cc + '"]')),
            vals:     Array.from(document.querySelectorAll('.eq-val-' + cc)),
        };
        _eqDomCache.set(cc, d);
    }
    return d;
}

function buildEQ() {
    _eqDomCache = null;
    ['U1','U2','L'].forEach(part => {
        EQ_CONTROLS.forEach(ctrl => { 
            let defVal = ctrl.def;
            if (part === 'U2' && ctrl.cc === 7) defVal = 100;
            eqState[part][ctrl.cc] = defVal; 
        });
    });

    const all = document.getElementById('eqAll');
    if (!all) return;
    all.innerHTML = EQ_SECTIONS.map(([title, ccs]) => `<section style="--n:${ccs.length}"><h3>${title.replace('&', '&amp;')}</h3><div>${ccs.map(cc => {
        const c = EQ_CONTROLS.find(x => x.cc === cc), note = `<small>${EQ_DESC[cc]}</small>`;
        return c.type === 'switch'
            ? `<div class="eq-s" title="${c.tip}. ${EQ_DESC[cc]}"><b>${c.label}</b><button type="button" class="sus-btn eq-switch" data-cc="${cc}" aria-label="${c.label}">OFF</button>${note}</div>`
            : `<div class="eq-f" title="${c.tip}. ${EQ_DESC[cc]}"><b>${c.label}</b><div class="eq-v"><div><i></i></div><input type="range" class="eq-fader" data-cc="${cc}" min="0" max="127" aria-label="${c.label}. ${EQ_DESC[cc]}"></div>
                <output class="eq-val eq-val-${cc}"></output><button type="button" class="eq-back" data-back="${cc}"></button>${note}</div>`;
    }).join('')}</div></section>`).join('');
    EQ_CONTROLS.forEach(ctrl => {
        const d = eqDom(ctrl.cc);
        d.faders.forEach(f => { f.value = ctrl.def; wireFader(f, ctrl); });
        d.vals.forEach(el => { el.innerText = formatVal(ctrl.label, ctrl.def); });
        d.switches.forEach(b => wireSwitch(b, ctrl));
    });
    all.addEventListener('click', ev => { const b = ev.target.closest('[data-back]'); if (b) resetControl(Number(b.dataset.back)); });
}

function wireSwitch(btn, ctrl) {
    btn.addEventListener('click', () => {
        const newVal = (eqState[activePart][ctrl.cc] || 0) > 63 ? 0 : 127;
        eqState[activePart][ctrl.cc] = newVal;
        btn.innerText = newVal > 63 ? 'ON' : 'OFF';
        btn.classList.toggle('sus-on', newVal > 63);
        sendCC(activePart, ctrl.cc, newVal);
        refreshEq();
        saveToneEQForPart(activePart);
        if (typeof saveAppState === 'function') saveAppState();
    });
}

function wireFader(fader, ctrl) {
    // Capture the active part when the drag starts so both 'input' and 'change'
    // use the same part even if the user switches EQ target mid-drag.
    let _faderPart = activePart;
    let _dragging = false;
    fader.addEventListener('pointerdown', () => { _dragging = true; _faderPart = activePart; });
    const _endDrag = () => { _dragging = false; };
    fader.addEventListener('pointerup', _endDrag);
    fader.addEventListener('pointercancel', _endDrag);
    fader.addEventListener('input', e => {
        const v = parseInt(e.target.value);
        // Pointer drag: keep the part captured at pointerdown. Keyboard/wheel (no pointer): follow the active part.
        if (!_dragging) _faderPart = activePart;
        eqDom(ctrl.cc).vals.forEach(sp => {
            sp.innerText = formatVal(ctrl.label, v);
        });
        eqDom(ctrl.cc).faders.forEach(other => {
            if (other !== fader) other.value = v;
        });
        // Programmatic writes must not echo back
        if (isEqProgrammatic()) return;
        const cur = eqState[_faderPart][ctrl.cc];
        if ((cur !== undefined ? cur : ctrl.def) === v) return;
        eqState[_faderPart][ctrl.cc] = v;
        if (ctrl.cc === 7) markVolumeManual(_faderPart, v);
        sendCC(_faderPart, ctrl.cc, v);
        refreshEq();
    });
    fader.addEventListener('change', () => {
        const v = parseInt(fader.value);
        const cur = eqState[_faderPart][ctrl.cc];
        if ((cur !== undefined ? cur : ctrl.def) !== v) {
            eqState[_faderPart][ctrl.cc] = v;
            if (ctrl.cc === 7) markVolumeManual(_faderPart, v);
            sendCC(_faderPart, ctrl.cc, v);
            eqDom(ctrl.cc).vals.forEach(sp => {
                sp.innerText = formatVal(ctrl.label, v);
            });
            eqDom(ctrl.cc).faders.forEach(other => {
                if (other !== fader) other.value = v;
            });
        }
        refreshEq();
        saveToneEQForPart(_faderPart);
        if (typeof saveAppState === 'function') saveAppState();
    });
}

// The value a control goes back to: the tone's own profile for this room (or the plain mix volume).
function toneDefault(part, ctrl) {
    if (ctrl.cc === 7) return mixVolume(part);
    if (PERFORMANCE_CCS.has(ctrl.cc)) return ctrl.def;
    return Number(layerProfile(part)[ctrl.cc] ?? ctrl.def);
}

function resetControl(cc) {
    const part = activePart, ctrl = EQ_CONTROLS.find(c => c.cc === cc), v = toneDefault(part, ctrl);
    if (cc === 7) volManual[part] = false;
    eqState[part][cc] = v;
    sendCC(part, cc, v);
    _sentProfile[part][cc] = v;
    switchEQ(part); // repaint only
    saveToneEQForPart(part);
    if (typeof saveAppState === 'function') saveAppState();
}

// Fill level, tone-default mark and per-control reset. View only: it reads the faders, never sends.
function paintEq() {
    const pc = v => (v / 1.27) + '%';
    EQ_CONTROLS.forEach(ctrl => eqDom(ctrl.cc).faders.forEach(f => {
        const v = Number(f.value), box = f.closest('.eq-v') || f;
        box.style.setProperty('--p', pc(v));
        const back = f.closest('.eq-f')?.querySelector('.eq-back');
        if (!back) return;
        const def = toneDefault(activePart, ctrl);
        box.style.setProperty('--d', pc(def));
        back.disabled = v === def;
        back.innerText = v === def ? 'Default' : '↺ ' + def;
        back.setAttribute('aria-label', ctrl.label + (v === def ? ' at its default' : ': reset to ' + def));
        back.title = v === def ? '' : "Back to this tone's own value";
    }));
    EQ_CONTROLS.forEach(ctrl => eqDom(ctrl.cc).switches.forEach(b => b.setAttribute('aria-pressed', b.classList.contains('sus-on'))));
}
let _eqPaintQueued = false;
function refreshEq() {
    if (_eqPaintQueued) return;
    _eqPaintQueued = true;
    Promise.resolve().then(() => { _eqPaintQueued = false; paintEq(); });
}

function switchEQ(part) {
    setActivePart(part);

    beginEqProgrammatic();
    EQ_CONTROLS.forEach(ctrl => {
        const val = eqState[part][ctrl.cc] !== undefined ? eqState[part][ctrl.cc] : ctrl.def;

        if (ctrl.type === 'switch') {
            eqDom(ctrl.cc).switches.forEach(btn => {
                btn.innerText = val > 63 ? 'ON' : 'OFF';
                btn.classList.toggle('sus-on', val > 63);
            });
        } else {
            eqDom(ctrl.cc).faders.forEach(fader => {
                fader.value = val;
            });
            eqDom(ctrl.cc).vals.forEach(valEl => {
                valEl.innerText = formatVal(ctrl.label, val);
            });
        }
    });
    // Switching EQ view does not touch CC72.
}

function resetEQ() {
    const part = activePart;
    volManual[part] = false;
    presetEQ[part] = null;
    resetToneEQForPart(part); // Clear user override in localStorage for this tone+env
    applySmartProfile(part);  // Re-apply authentic tone+env preset 
    if (physCC64[part] > 0 && typeof scheduleSustainResync === 'function') {
        scheduleSustainResync(part, SUSTAIN_TAPS);
    }
}

function formatVal(label, val) {
    if (label === 'PAN') {
        if (val === 64) return 'C';
        return val < 64 ? 'L' + (64 - val) : 'R' + (val - 64);
    }
    if (label === 'DETUNE') {
        if (val === 64) return '0c';
        const cents = Math.round((val - 64) * 50 / (val > 64 ? 63 : 64));
        return (cents > 0 ? '+' : '') + cents + 'c';
    }
    return val;
}

