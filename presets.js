// ======================================================================
const GH_OWNER = 'jcgit-coding';
const GH_REPO  = 'casio-ct-s500-controller';
const GH_FILE  = 'presets.json';
const GH_API   = `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${GH_FILE}`;

let ghFileSha = null; // current SHA of presets.json on GitHub (needed for PUT)

function updateSyncStatus(msg) {
    const el = document.getElementById('syncAutoStatus');
    if (el) el.innerText = msg;
}

function ghToken() { return localStorage.getItem('casioGhToken') || localStorage.getItem('github_pat') || ''; }

// Merge two preset stores by timestamp -- most recent entry wins.
// Tombstones ({_deleted,_ts}) are kept so deletions propagate across devices.
// Old presets without _ts lose to any timestamped version (_ts ?? 0 = epoch).
function mergePresetStores(local, cloud) {
    const merged = {};
    const keys = new Set([...Object.keys(local), ...Object.keys(cloud)]);
    for (const key of keys) {
        const l = local[key], c = cloud[key];
        if (!l) { merged[key] = c; continue; }
        if (!c) { merged[key] = l; continue; }
        merged[key] = (c._ts ?? 0) >= (l._ts ?? 0) ? c : l;
    }
    return merged;
}

async function syncPull() {
    try {
        // Public read -- no auth needed
        const res = await fetch(GH_API + '?t=' + Date.now(), {
            headers: { 'Accept': 'application/vnd.github.v3+json' }
        });
        if (!res.ok) return false;
        const json = await res.json();
        ghFileSha = json.sha;
        const cloud = JSON.parse(decodeURIComponent(escape(atob(json.content.replace(/\n/g, '')))));
        const local = readPresetsStore();
        const merged = mergePresetStores(local, cloud);
        localStorage.setItem('casioPresets', JSON.stringify(merged));
        renderPresets();
        return true;
    } catch { return false; }
}

// Serialized push queue -- prevents concurrent PUTs racing on the same SHA
let _syncQueue = Promise.resolve();
function syncPush() {
    _syncQueue = _syncQueue.catch(() => {}).then(() => _syncPushOnce());
    return _syncQueue;
}

async function _syncPushOnce(retried = false) {
    const token = ghToken();
    if (!token) { updateSyncStatus('No GitHub token'); return; }
    try {
        updateSyncStatus('Saving...');
        if (!ghFileSha) await syncPull();
        const presets = readPresetsStore();
        const content = btoa(unescape(encodeURIComponent(JSON.stringify(presets, null, 2))));
        const body = { message: 'Update presets', content };
        if (ghFileSha) body.sha = ghFileSha;
        const res = await fetch(GH_API, {
            method: 'PUT',
            headers: {
                'Authorization': 'Bearer ' + token,
                'Accept': 'application/vnd.github.v3+json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });
        if (res.status === 409 && !retried) {
            // SHA conflict from a concurrent write -- re-fetch, merge, retry once
            ghFileSha = null;
            await syncPull();
            return _syncPushOnce(true);
        }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.message || res.status);
        }
        const data = await res.json();
        ghFileSha = data.content.sha;
        updateSyncStatus('✔ Saved to GitHub');
    } catch(e) {
        console.error('syncPush:', e);
        updateSyncStatus('Error: ' + e.message);
    }
}

async function autoSyncInit() {
    updateSyncStatus('Loading presets...');
    const ok = await syncPull();
    if (ok) {
        updateSyncStatus(ghToken() ? 'GitHub connected' : 'Presets loaded (read only)');
    } else {
        updateSyncStatus('Offline - using local presets');
    }
    showTokenState();
}

function initPresets() {
    document.getElementById('presetForm').addEventListener('submit', e => {
        e.preventDefault();
        const input = document.getElementById('presetName'), name = input.value.trim();
        if (!name) { updateSyncStatus('Enter a name for the preset.'); input.focus(); return; }
        const old = readPresetsStore()[name];
        if (old && !old._deleted) return askPreset(name, 'replace');
        captureAndSavePreset(name);
        input.value = '';
    });
    document.getElementById('presetsList').addEventListener('click', onPresetClick);
    document.getElementById('presetsReady').addEventListener('click', e => { const b = e.target.closest('button'); if (b) loadReady(b.dataset.name); });
    document.querySelector('.nav-tab[data-target="view-presets"]').addEventListener('click', () => { presetAsk = null; renderPresets(); });
    initSettings();

    // â"€â"€ Exportar a archivo JSON â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€
    document.getElementById('btnExportPresets')?.addEventListener('click', () => {
        const json = localStorage.getItem('casioPresets') || '{}';
        const blob = new Blob([json], { type: 'application/json' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href = url; a.download = 'casio-presets.json'; a.click();
        URL.revokeObjectURL(url);
    });

    // â"€â"€ Importar desde archivo JSON â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€
    document.getElementById('btnImportPresets')?.addEventListener('click', () => {
        document.getElementById('fileImportPresets')?.click();
    });
    document.getElementById('fileImportPresets')?.addEventListener('change', e => {
        const file = e.target.files[0]; if (!file) return;
        const reader = new FileReader();
        reader.onload = ev => {
            try {
                const imported = JSON.parse(ev.target.result);
                if (typeof imported !== 'object' || Array.isArray(imported)) throw new Error();
                const existing = JSON.parse(localStorage.getItem('casioPresets') || '{}');
                const collisions = Object.keys(imported).filter(k => k in existing);
                if (collisions.length > 0) {
                    if (!confirm(`Import will overwrite ${collisions.length} existing preset(s): ${collisions.join(',')} Continue?`)) return;
                }
                Object.assign(existing, imported);
                localStorage.setItem('casioPresets', JSON.stringify(existing));
                renderPresets();
                // Do not call syncPush here: syncPull dentro de syncPush puede pisar los datos importados
            } catch { alert('Invalid file.'); }
        };
        reader.readAsText(file);
        e.target.value = '';
    });

    // â"€â"€ Subir / Bajar manual â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€â"€
    document.getElementById('btnSyncPush')?.addEventListener('click', () => syncPush());
    document.getElementById('btnSyncPull')?.addEventListener('click', async () => {
        const ok = await syncPull();
        updateSyncStatus(ok ? '✔ Presets updated' : 'Offline');
    });

    renderPresets();
    autoSyncInit();
}

function captureAndSavePreset(name) {
    const eqSnap = JSON.parse(JSON.stringify(eqState));
    // CC7 (Volume) is governed by Part Mix Rules -- not per-preset character
    // CC72 (Release) is not per-preset state
    ['U1','U2','L'].forEach(p => {
        delete eqSnap[p][7];  delete eqSnap[p]['7'];
        delete eqSnap[p][72]; delete eqSnap[p]['72'];
    });
    const data = {
        _ts:              Date.now(),
        _v:               APP_STATE_VERSION,
        eqState:          eqSnap,
        environment:      currentEnv,
        globalTranspose:  globalTranspose,
        globalOctave:     globalOctave,
        activeCategories: JSON.parse(JSON.stringify(activeCategories)),
        tones: {
            U1: currentTone.U1?.id ?? '',
            U2: currentTone.U2?.id ?? '',
            L:  currentTone.L?.id  ?? '',
        },
        searchFilters: {
            U1: window.toneSearch?.U1?.searchEl?.value ?? 'Piano',
            U2: window.toneSearch?.U2?.searchEl?.value ?? 'Pad',
            L:  window.toneSearch?.L?.searchEl?.value  ?? 'String',
        }
    };
    const presets = readPresetsStore();
    presets[name] = data;
    presetLoaded = name;
    localStorage.setItem("casioPresets", JSON.stringify(presets));
    renderPresets();
    syncPush();
}

function loadPreset(data) {
    readyTimers.forEach(clearTimeout);
    // Acoustic profile the CCs were captured under: restore the selector too, so a preset made
    // in Hall does not load into a Studio selector (a later tone change would re-derive in Studio).
    if (typeof data.environment === 'string' && ['Studio','Live','Hall','Jazz'].includes(data.environment)) {
        currentEnv = data.environment;
        try { localStorage.setItem('casioEnv', currentEnv); } catch (e) {}
        const envSel = document.getElementById('envSelector');
        if (envSel) envSel.value = currentEnv;
    }
    if (data.activeCategories) Object.assign(activeCategories, data.activeCategories);
    // Presets captured before the octave redesign (no _v) carry the legacy -1
    // compensation. Loading them must not resurrect it on top of the new defaults.
    ['U1','U2','L'].forEach(part => {
        if (data.eqState?.[part]) {
            // Start from defaults so CCs missing in older presets don't keep the previous values
            EQ_CONTROLS.forEach(ctrl => { eqState[part][ctrl.cc] = ctrl.def; });
            Object.assign(eqState[part], data.eqState[part]);
            delete eqState[part][72]; delete eqState[part]['72'];
        }
    });
    ['U1','U2','L'].forEach(part => {
        // Restore tone selection -- new presets store numeric id, old ones stored text.
        // Restore filter first so the tone appears in context (and the chip highlights).
        if (data.tones?.[part] !== undefined && data.tones[part] !== '') {
            const ts = window.toneSearch?.[part];
            if (ts && data.searchFilters?.[part] !== undefined) {
                ts.searchEl.value = data.searchFilters[part];
                ts.searchEl.dispatchEvent(new Event('input'));
            }
            const byId = typeof data.tones[part] === 'number';
            selectToneInList(part, byId
                ? (d)    => d.id === Virtual.resolve(data.tones[part])
                : (d, o) => o.text === data.tones[part]);
        }
    });

    // Restore global pitch (validation, UI and debounced send live in pitch.js)
    if (data.globalTranspose !== undefined || data.globalOctave !== undefined) {
        Pitch.setBoth(data.globalOctave, data.globalTranspose, 'preset');
    }

    ['U1','U2','L'].forEach(part => { if (data.eqState?.[part]) keepPresetEQ(part); else presetEQ[part] = null; });
    resetMixHierarchy(); // presets do not store CC7: it depends on the three tones just selected
    switchEQ(activePart);
    pushAllToKeyboard();
}

function readPresetsStore() {
    try { return JSON.parse(localStorage.getItem("casioPresets") || "{}") || {}; }
    catch(e) {
        console.error('[presets] corrupted storage, backing up:', e);
        try { localStorage.setItem('casioPresets.corrupt.' + Date.now(), localStorage.getItem('casioPresets')); } catch(_) {}
        return {};
    }
}

const PRESET_PARTS = ['U1', 'U2', 'L'];
const presetHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let presetLoaded = ''; // name of the last one loaded or saved here
let presetAsk = null;  // { name, what }: the card that is waiting for Yes or No

// The tones of U1, U2 and L that a preset gives on this device (with Virtual off, the similar tones of the Casio).
function presetTones(tones) {
    const all = window.toneSearch?.U1?.allTones || [];
    return PRESET_PARTS.map(p => {
        const v = tones?.[p];
        if (v === undefined || v === '') return null;
        const t = typeof v === 'number' ? all.find(x => x.id === Virtual.resolve(v)) : all.find(x => x.label === v);
        return { part: p, id: t?.id, label: t ? t.label : typeof v === 'number' ? 'Sound not on this device' : v };
    }).filter(Boolean);
}
const presetLayers = list => list.map(t => `<li class="mx-${t.part}"><i>${t.part}</i>${presetHtml(t.label)}${Virtual.isVirtual(t.id) ? '<small>Virtual</small>' : ''}</li>`).join('');
const presetInfo = (room, transpose, octave) => {
    const sign = n => n < 0 ? '−' + -n : n > 0 ? '+' + n : '0';
    return [room && 'Room ' + room, transpose !== undefined && 'Transpose ' + sign(transpose), octave !== undefined && 'Octave ' + sign(octave)].filter(Boolean).join(' · ');
};
// Still what sounds now, not only the last one touched.
const presetIsOn = (name, list, d = {}) => presetLoaded === name && list.every(t => currentTone[t.part]?.id === t.id)
    && (d.environment === undefined || d.environment === currentEnv)
    && (d.globalTranspose === undefined || d.globalTranspose === globalTranspose)
    && (d.globalOctave === undefined || d.globalOctave === globalOctave);

function renderPresets() {
    const put = (id, html) => { const el = document.getElementById(id); if (el._html !== html) { el._html = html; el.innerHTML = html; } };
    put('prNow', presetLayers(PRESET_PARTS.filter(p => currentTone[p]).map(p => ({ part: p, id: currentTone[p].id, label: currentTone[p].text || currentTone[p].name }))));
    put('prNowInfo', presetInfo(currentEnv, globalTranspose, globalOctave));
    const card = (name, list, info, on, buttons) => `<article class="mx-browser pr-card${on ? ' pr-on' : ''}" data-name="${presetHtml(name)}">
        <h3>${presetHtml(name)}${on ? '<em>Loaded</em>' : ''}</h3><ul class="pr-lay">${presetLayers(list)}</ul><p class="pr-info">${info}</p><div class="pr-acts">${buttons}</div></article>`;
    const mine = Object.entries(readPresetsStore()).filter(([, d]) => d && !d._deleted); // _deleted: deleted on another device
    put('prCount', String(mine.length || ''));
    put('presetsList', mine.map(([name, d]) => {
        const list = presetTones(d.tones), ask = presetAsk?.name === name ? presetAsk.what : '';
        return card(name, list, presetHtml(presetInfo(d.environment, d.globalTranspose, d.globalOctave)), presetIsOn(name, list, d), ask
            ? `<span>${ask === 'replace' ? 'Replace it with the current sound?' : 'Delete this preset?'}</span><button type="button" data-do="${ask}-yes" class="${ask === 'delete' ? 'pr-del' : 'on'}">Yes</button><button type="button" data-do="no">No</button>`
            : '<button type="button" class="on" data-do="load">Load</button><button type="button" data-do="replace" title="Save the current sound in this preset">Replace</button><button type="button" class="pr-del" data-do="delete">Delete</button>');
    }).join('') || '<p class="pr-info">No presets yet. Set your sound in the Mixer, type a name and press Save.</p>');
    put('presetsReady', Object.entries(READY_SOUNDS).map(([name, tones]) => {
        const list = presetTones(tones);
        return card(name, list, 'With the current Room, Transpose and Octave', presetIsOn('ready:' + name, list), `<button type="button" class="on" data-name="${name}">Load</button>`);
    }).join(''));
}
// Called on every tone or EQ change; it only paints while the page is open.
let presetsQueued = false;
function refreshPresets() {
    if (presetsQueued || !document.getElementById('view-presets').classList.contains('active')) return;
    presetsQueued = true;
    requestAnimationFrame(() => { presetsQueued = false; renderPresets(); });
}

function askPreset(name, what) {
    presetAsk = { name, what };
    renderPresets();
    const card = [...document.querySelectorAll('#presetsList .pr-card')].find(c => c.dataset.name === name);
    card?.scrollIntoView({ block: 'nearest' });
    card?.querySelector('[data-do="no"]').focus({ preventScroll: true });
}
function onPresetClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    const name = b.closest('.pr-card').dataset.name, todo = b.dataset.do;
    if (todo === 'replace' || todo === 'delete') return askPreset(name, todo);
    presetAsk = null;
    if (todo === 'load') { presetLoaded = name; loadPreset(readPresetsStore()[name]); }
    else if (todo === 'replace-yes') { captureAndSavePreset(name); document.getElementById('presetName').value = ''; }
    else if (todo === 'delete-yes') {
        const p = readPresetsStore();
        p[name] = { _deleted: true, _ts: Date.now() }; // tombstone so deletion propagates to other devices
        localStorage.setItem('casioPresets', JSON.stringify(p));
        syncPush();
    }
    renderPresets();
}

// Tones to start from (they were the scenes of the Virtual tab). They are not saved to GitHub.
const READY_SOUNDS = {
    'Piano':       { U1: 1,   U2: 8,   L: 212 },
    'Piano + pad': { U1: 1,   U2: 490, L: 271 },
    'Organ':       { U1: 92,  U2: 517, L: 215 },
    'Strings':     { U1: 271, U2: 517, L: 266 },
};
let readyTimers = [];
function loadReady(name) {
    const tones = READY_SOUNDS[name];
    presetLoaded = 'ready:' + name;
    // One tone at a time: a burst of Program Changes and CCs overflows the Casio's MIDI buffer.
    readyTimers.forEach(clearTimeout);
    readyTimers = ['L', 'U2', 'U1'].filter(p => tones[p] && currentTone[p]?.id !== tones[p]).map((p, i) => setTimeout(() => Mixer.assign(p, tones[p], true), i * 400));
    renderPresets();
}

function showTokenState() {
    document.getElementById('syncTokenDisplay').innerText = ghToken() ? '✔ Token saved on this device' : 'No token: presets, songs and events are read only';
}
function openSettings(section) {
    document.querySelector('.nav-tab[data-target="view-settings"]').click();
    showSettings(section);
}
function showSettings(section) {
    document.querySelectorAll('#setSide button').forEach(b => {
        const on = b.dataset.sec === section;
        b.classList.toggle('active-tab', on); b.setAttribute('aria-pressed', on);
        document.getElementById(b.dataset.sec).hidden = !on;
    });
}
function initSettings() {
    document.getElementById('setSide').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showSettings(b.dataset.sec); });
    showSettings('setMidi');
}

// Bump whenever the persisted shape/meaning changes. Older snapshots are
// migrated in loadAppState() instead of being silently trusted.
const APP_STATE_VERSION = 322;

function saveAppState() {
    if (typeof LayerTest !== 'undefined' && LayerTest.running) return; // it moves the tones around and puts them back
    // Deep-copy eqState excluding PERFORMANCE_CCS (live-state -- must not be forced on reload)
    const eqSnap = {};
    ['U1','U2','L'].forEach(p => {
        eqSnap[p] = {};
        Object.entries(eqState[p]).forEach(([cc, v]) => {
            if (!PERFORMANCE_CCS.has(Number(cc))) eqSnap[p][cc] = v;
        });
    });
    const appState = {
        v: APP_STATE_VERSION,
        eqState: eqSnap,
        activeCategories,
        globalTranspose,
        globalOctave,
        activePart
    };
    try { localStorage.setItem('casioAppState', JSON.stringify(appState)); }
    catch(e) { console.warn('[state] save failed:', e); }
}

function loadAppState() {
    try {
        const saved = JSON.parse(localStorage.getItem('casioAppState'));
        if (!saved) return false;

        // ── Migración de snapshots viejos ──────────────────────────────
        // Hasta v291 el diseño compensaba una octava del Casio con globalOctave=-1
        // (y U1.oct=-1). v292/v293 lo eliminaron de los defaults, pero el snapshot
        // persistido seguía trayendo -1: loadAppState lo restauraba en cada arranque
        // y el auto-guardado (1 s) lo volvía a escribir. El default del código no
        // basta; hay que migrar el valor guardado una sola vez.
        if ((Number(saved.v) || 0) < APP_STATE_VERSION) {
            // v316: the default octave is -1 again (PITCH_DEFAULT_OCTAVE). Older snapshots may hold
            // 0, -2 or -3 from the previous defaults/ranges: start from the default once.
            saved.globalOctave = PITCH_DEFAULT_OCTAVE;
            // v322: U2 volume is 100 like U1/L (it was 75). The saved snapshot kept the old 75 and
            // re-sent it to the keyboard on every connect, so fix the stored value once.
            if (saved.eqState && saved.eqState.U2 && Number(saved.eqState.U2[7]) === 75) saved.eqState.U2[7] = 100;
            saved.v = APP_STATE_VERSION;
            try { localStorage.setItem('casioAppState', JSON.stringify(saved)); } catch(e) {}
        }

        if (saved.eqState) {
            Object.assign(eqState, saved.eqState);
            // CC77 (Vibrato Depth) is relative, 64 = neutral. Older builds defaulted the
            // fader to 0 (= -64, max negative depth) and persisted it: migrate to neutral.
            ['U1','U2','L'].forEach(p => { if (eqState[p] && Number(eqState[p][77]) === 0) eqState[p][77] = 64; });
            // Purge obsolete phantom CCs and CC72 (CC72 is never persisted)
            ['U1','U2','L'].forEach(p => {
                [72, 95].forEach(cc => {
                    delete eqState[p][cc]; delete eqState[p][String(cc)];
                });
            });
        }
        if (saved.activeCategories) Object.assign(activeCategories, saved.activeCategories);
        // v329: OCTAVE/TRANSPOSE are NOT restored from the saved state. A stale value kept in the
        // browser storage made the keyboard start transposed. Startup always uses the defaults
        // (octave PITCH_DEFAULT_OCTAVE, transpose 0); presets can still set them explicitly.

        if (saved.activePart) {
            setActivePart(saved.activePart);
        }
        
        // Startup ALWAYS enforces default instruments and search filters (Option A):
        // U1: Preset "Piano" -> Tone 1 "1. Stage Piano"
        // U2: Preset "Pad" -> Tone 490 "Warm Pad"
        // L:  Preset "Strings" -> Tone 271 "Stereo Strings"
        // One piano only (v430): ADV PIANO PAD and STRINGS PIANO bring their own, and two pianos cancel each other.
        const startupDefaults = {
            U1: { filter: 'Piano', id: 1 },
            U2: { filter: 'Pad', id: 490 },
            L:  { filter: 'String', id: 271 }
        };
        ['U1', 'U2', 'L'].forEach(part => {
            const def = startupDefaults[part];
            const ts = window.toneSearch?.[part];
            if (ts && ts.searchEl) {
                ts.searchEl.value = def.filter;
                ts.searchEl.dispatchEvent(new Event('input'));
            }
            selectToneInList(part, d => d.id === def.id, true);
        });

        // The saved EQ and volume belong to the tones of the last session, not to the startup ones (a piano started
        // with the EQ of strings): each startup tone takes its own profile, with what was moved by hand on it.
        ['U1', 'U2', 'L'].forEach(part => { volManual[part] = false; applySmartProfile(part); });
        switchEQ(activePart); // updates sliders on screen

        // If MIDI is already connected (USB was not unplugged between reloads),
        // send tones and CCs so the Casio accurately matches the instruments on screen.
        if (midiOutput) pushAllToKeyboard(false);

        return true;
    } catch (e) {
        console.error("Error loading app state:", e);
        return false;
    }
}
