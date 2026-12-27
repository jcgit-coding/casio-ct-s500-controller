// ======================================================================
//  MIDI state
// ======================================================================
let midiAccess  = null;
let midiInput   = null;
let midiOutput  = null;


// The app has NO sustain control: sustain is handled directly by the player (pedal / Casio panel).
// The app NEVER sends CC72 (Release Time) to the keyboard: the Casio's own sustain is implemented
// through it (MIDI Implementation 7.13), so any CC72 from the app overwrites that sustain.
// Taps used to re-assert the physical pedal (CC64) after ANY burst of CCs. The CT-S500 resets its
// controllers (on every channel) after a large burst, and over Bluetooth the
// outgoing queue can still be draining hundreds of ms after the app finished
// writing -- hence the deliberately late last tap.
const SUSTAIN_TAPS = [100, 200, 350, 550, 850, 1300];

// CCs that represent live performance state -- never save to toneEQ, never reset on tone/env change.
// CC1=Modulation, CC5=Portamento Time, CC65=Portamento SW, CC66=Sostenuto, CC67=Soft Pedal
// (Sostenuto/Soft stay in the app: the player only owns a sustain pedal, CC64.)
const PERFORMANCE_CCS = new Set([1, 5, 65, 66, 67]);

// Global pitch (OCTAVE + TRANSPOSE) lives in pitch.js -- single owner.
// See Pitch.get() / Pitch.setOctave() / Pitch.setTranspose() / Pitch.reassert().
const pendingBank = { U1: 1, U2: 28, L: 34 };
const pendingLSB  = { U1: 0, U2: 0, L: 0 };

// MIDI channel per part
const CHANNEL = { U1: 0, U2: 1, L: 2 };

// Last CC64 value received from the Casio per part (physical sustain button/pedal).
// Tracked so bursts that reset CT-S500 controllers can re-assert it.
const physCC64 = { U1: 0, U2: 0, L: 0 };
const appPedal = { U1: false, U2: false, L: false }; // the app pressed CC64 again on that part: it also has to release it
function releaseAppPedal(part, always) {
    _pendingSustain[part].forEach(clearTimeout); _pendingSustain[part] = [];
    if (appPedal[part] || always) sendCC(part, 64, 0);
    appPedal[part] = false;
}
function repeatPedal(part) {
    if (physCC64[part] <= 0) return;
    sendCC(part, 64, physCC64[part]);
    appPedal[part] = true;
}




// In-memory EQ values per part
const eqState = { U1: {}, U2: {}, L: {} };

// Per-part tone search refs -- used by loadAppState / loadPreset / onMIDIMessage
window.toneSearch = {};

// Tone applied to each part ({ id, bank, lsb, program, text }). Source of truth for save/presets/push --
const currentTone = { U1: null, U2: null, L: null };

// Per-part cancellable timers -- shared by scheduleProfile and scheduleSustainResync.
const _pendingProfile = { U1: [], U2: [], L: [] };
const _pendingSustain = { U1: [], U2: [], L: [] };

// Per-tone+environment EQ overrides: toneEQ[toneId][environment] = { cc: val, ... }
// Saved to localStorage 'casioToneEQ'. When set, overrides the category profile.
let toneEQ = {};

function saveToneEQ() {
    try { localStorage.setItem('casioToneEQ', JSON.stringify(toneEQ)); } catch(e) {}
}
function loadToneEQ() {
    try {
        toneEQ = JSON.parse(localStorage.getItem('casioToneEQ') || '{}');
        // Purge any CC7 (Volume) values saved by older versions -- volume is now always
        // governed by Part Mix Rules and must never be locked per-tone.
        for (const id of Object.keys(toneEQ)) {
            for (const env of Object.keys(toneEQ[id])) {
                delete toneEQ[id][env][7];  delete toneEQ[id][env]['7'];
                delete toneEQ[id][env][72]; delete toneEQ[id][env]['72'];
                // CC11 (Expression) is a global dynamics trim, not per-tone timbre.
                // Purge stale saved values so an old 80 (attenuated) can never persist.
                delete toneEQ[id][env][11]; delete toneEQ[id][env]['11'];
            }
        }
        migrateLegacyToneEQ();
    } catch(e) { toneEQ = {}; }
}

// M3: before v303 an override was a COPY of the whole profile (9 CCs), which froze old, unguarded
// values per tone+environment and let them bypass the realism limits forever. Overrides are now a
// sparse diff. A full copy cannot be turned into a diff (we do not know what the user really moved),
// so legacy full copies are removed ONCE; the previous data is kept under 'casioToneEQ_backup_<time>'.
const TONE_EQ_FORMAT = '2';
const TONE_PROFILE_CCS = [74, 71, 73, 76, 77, 78, 91, 93, 94];
function migrateLegacyToneEQ() {
    let fmt = null;
    try { fmt = localStorage.getItem('casioToneEQ_fmt'); } catch (e) {}
    if (fmt === TONE_EQ_FORMAT) return;
    const before = JSON.stringify(toneEQ);
    let dropped = 0;
    for (const id of Object.keys(toneEQ)) {
        for (const env of Object.keys(toneEQ[id])) {
            const n = TONE_PROFILE_CCS.filter(cc => toneEQ[id][env][cc] !== undefined || toneEQ[id][env][String(cc)] !== undefined).length;
            if (n >= 8) { delete toneEQ[id][env]; dropped++; }
        }
        if (!Object.keys(toneEQ[id]).length) delete toneEQ[id];
    }
    try {
        if (dropped) localStorage.setItem('casioToneEQ_backup_' + Date.now(), before);
        localStorage.setItem('casioToneEQ_fmt', TONE_EQ_FORMAT);
    } catch (e) {}
    if (dropped) { saveToneEQ(); console.log('[toneEQ] removed ' + dropped + ' legacy full-profile overrides (backup saved)'); }
}

// Save current eqState for the active part's tone+environment
function saveToneEQForPart(part) {
    const tone = currentTone[part];
    if (!tone) return;
    if (presetEQ[part]?.id === tone.id) keepPresetEQ(part);
    const id = tone.id;
    if (!toneEQ[id]) toneEQ[id] = {};
    const profile = Object.assign({}, eqState[part]);
    // CC7 (Volume) is per-part mix balance -- never persist in toneEQ
    delete profile[7]; delete profile['7'];
    // CC72 (Release) is never an EQ value -- never persist
    delete profile[72]; delete profile['72'];
    // CC11 (Expression) is a global dynamics trim (default 127 = full) -- never persist
    delete profile[11]; delete profile['11'];
    // Performance CCs (modulation, pedal switches) are live state -- never persist
    PERFORMANCE_CCS.forEach(cc => { delete profile[cc]; delete profile[String(cc)]; });
    // Persist only what the user actually moved (diff vs the base profile). Copying the whole
    // profile froze ~11 CCs per tone+environment and later profile improvements never reached it.
    // BYPASS EQ is a diagnostic mode and never persists.
    if (typeof eqBypass !== 'undefined' && eqBypass) return;
    const base = getToneEnvPreset(tone, activeCategories[part], currentEnv);
    const diff = {};
    for (const [cc, val] of Object.entries(profile)) {
        let ref = base[cc];
        if (ref === undefined) ref = EQ_CONTROLS.find(c => String(c.cc) === String(cc))?.def;
        if (ref === undefined || Number(ref) !== Number(val)) diff[cc] = val;
    }
    if (Object.keys(diff).length) {
        toneEQ[id][currentEnv] = diff;
    } else {
        delete toneEQ[id][currentEnv];
        if (!Object.keys(toneEQ[id]).length) delete toneEQ[id];
    }
    saveToneEQ();
}

// Delete saved profile for a tone+environment (reset to category default)
function resetToneEQForPart(part) {
    const tone = currentTone[part];
    if (!tone) return;
    const id = tone.id;
    if (toneEQ[id]) { delete toneEQ[id][currentEnv]; if (!Object.keys(toneEQ[id]).length) delete toneEQ[id]; }
    saveToneEQ();
}

// Which part the EQ panel is editing
let activePart = 'U1';
function setActivePart(part) {
    activePart = part;
    Mixer.refresh();
}
// MIDI connection state
let midiInitAttempted = false;
let _midiConnectTimer = null;
let _lastMidiOutputId = null;
let _midiLostAt = 0; // when the Casio stopped being there (0 = it is there)
const MIDI_AWAY_MS = 2000; // away for longer than this, it may have been turned off
let _forceMidiResync = false;
// Guard: until this timestamp, the EQ fader 'input' events are ignored.
// Some mobile browsers (Android Chrome) fire 'input' on programmatic .value
// changes -- and those events can arrive on a later task, after the synchronous
// guard would already have been cleared. Windowed guard covers both.
// Cost of the window: a genuine user drag within ~100 ms of a programmatic
// write is swallowed (the fader still shows the value, MIDI is re-sent by the
// next change / resync).
let _eqSwitchingUntil = 0;
function isEqProgrammatic() { return Date.now() < _eqSwitchingUntil; }
// 250ms: Android Chrome fires 'input' asynchronously after programmatic fader.value writes;
// 100ms was too short and let spurious ~17-CC bursts through, resetting CC72 on all channels.
function beginEqProgrammatic(ms = 250) { _eqSwitchingUntil = Date.now() + ms; }

// ======================================================================
//  MIDI INIT -- always-on with auto-reconnect
// ======================================================================
function initMIDI() {
    if (!navigator.requestMIDIAccess) {
        setStatus("Web MIDI not supported (Use Chrome or Edge)", false);
        return;
    }
    setStatus("Connecting...", false);

    function onAccess(access) {
        midiAccess = access;
        // Debounce: statechange fires for every port open/close; batch into one reconnect
        access.onstatechange = () => {
            clearTimeout(_midiConnectTimer);
            _midiConnectTimer = setTimeout(() => reconnectMIDI(), 300);
        };
        reconnectMIDI();
    }

    function onError(err) {
        console.error('[MIDI] error:', err.name, err.message);
        setStatus("MIDI blocked: tap to retry", false);
        const warn = document.getElementById('midiPermissionWarn');
        if (warn) warn.style.display = 'block';
    }

    // Use sysex: false to avoid Chrome permission prompt/blocking on load
    navigator.requestMIDIAccess({ sysex: false }).then(onAccess, onError);
}

function reconnectMIDI() {
    // Detach old input handler first -- prevents ghost messages and Virtual duplicate notes
    if (midiInput) { midiInput.onmidimessage = null; }
    midiInput  = null;
    midiOutput = null;

    const allOuts = [...midiAccess.outputs.values()];
    const allIns  = [...midiAccess.inputs.values()];
    console.log('[MIDI] outputs:', allOuts.map(o => o.name + ' state=' + o.state + ' conn=' + o.connection));
    console.log('[MIDI] inputs:', allIns.map(i => i.name + ' state=' + i.state + ' conn=' + i.connection));

    // Transport: Bluetooth (WU-BT10 / BLE MIDI) vs wired (USB cable). Name-based, since
    // Web MIDI exposes no transport field. Virtual cables are never the keyboard.
    const isBle = p => /WU-BT|BLE|BLUETOOTH/i.test(p.name);
    const isVirtual = p => /LOOPMIDI|RTPMIDI|VIRTUAL|THROUGH/i.test(p.name);
    const isCasio = p => /CASIO|CT-S/i.test(p.name);
    // Score within a transport: CASIO/CT-S > USB > generic MIDI > any.
    const portScore = p => {
        const n = p.name.toUpperCase();
        if (isVirtual(p)) return 1;
        if (isCasio(p)) return 5;
        if (n.includes("USB")) return 3;
        if (n.includes("MIDI")) return 2;
        return 1;
    };
    const usable = ports => ports.filter(p => p.state === 'connected' && !/THROUGH/i.test(p.name));
    const best = ports => ports.reduce((b, p) => (!b || portScore(p) > portScore(b)) ? p : b, null);

    // Preference: auto (cable first, Bluetooth as fallback) | wired | ble. Persisted.
    let pref = 'auto';
    try { pref = localStorage.getItem('casioMidiTransport') || 'auto'; } catch (e) {}
    const outs = usable(allOuts), ins = usable(allIns);
    // A forced transport that has no port must NOT leave the app disconnected (the preference is stored
    // per device: "Solo Bluetooth" left on a tablet silently ignored the USB cable). Fall back to auto.
    let _fellBack = false;
    const pick = (list, want) => {
        const wired = list.filter(p => !isBle(p)), ble = list.filter(isBle);
        const auto = () => best(wired.filter(p => !isVirtual(p))) || best(ble) || best(wired);
        if (want === 'ble')   { const p = best(ble);   if (p) return p; _fellBack = _fellBack || !!auto(); return auto(); }
        if (want === 'wired') { const p = best(wired); if (p) return p; _fellBack = _fellBack || !!auto(); return auto(); }
        return auto();
    };
    midiOutput = pick(outs, pref);
    // Input follows the output's transport so a cable output never pairs with a BT input.
    const inWant = midiOutput ? (isBle(midiOutput) ? 'ble' : 'wired') : pref;
    midiInput  = pick(ins, inWant) || pick(ins, pref);
    const _tp = document.getElementById('midiTransportInfo');
    if (_tp) _tp.textContent =
        'Out: ' + (outs.map(o => o.name + (isBle(o) ? ' [BT]' : '')).join(', ') || '—') +
        ' | In: ' + (ins.map(i => i.name + (isBle(i) ? ' [BT]' : '')).join(', ') || '—') +
        (_fellBack ? '  (no port for the selected connection "' + pref + '"; using what was found)' : '');
    console.log('[MIDI] selected output:', midiOutput?.name, '| selected input:', midiInput?.name);

    if (midiOutput) {
        midiOutput.open().catch(console.error);
    } else if (!_midiLostAt) _midiLostAt = Date.now();
    if (midiInput) {
        midiInput.onmidimessage = onMIDIMessage;
    }

    if (midiOutput || midiInput) {
        const name = (midiOutput || midiInput).name;
        const label = midiOutput && midiInput ? "✓ " + name
                    : midiOutput ? "✓ " + name + " (output only)"
                    : "✓ " + name + " (input only)";
        setStatus(label, !!(midiOutput || midiInput));
        document.getElementById("connectBtn").innerText = "Reconnect";
        const warn = document.getElementById('midiPermissionWarn');
        if (warn) warn.style.display = 'none';
        if (midiOutput) {
            // Resync only when the output actually changed (or on manual Reconnect):
            // Bluetooth ports flap, and every statechange must not reset the 3 tones.
            // The port keeps its id when the Casio is turned off and on, but the Casio forgets tones and EQ.
            const changed = _lastMidiOutputId !== midiOutput.id || (_midiLostAt > 0 && Date.now() - _midiLostAt > MIDI_AWAY_MS);
            _lastMidiOutputId = midiOutput.id;
            _midiLostAt = 0;
            // The pedal may have gone up while the cable was out: it counts again when the Casio sends it.
            if (changed) ['U1', 'U2', 'L'].forEach(p => { physCC64[p] = 0; releaseAppPedal(p); });
            if (changed || _forceMidiResync) pushAllToKeyboard(false);
            _forceMidiResync = false;
        }
    } else {
        const outs = [...midiAccess.outputs.values()].filter(o => o.state === 'connected').length;
        const ins  = [...midiAccess.inputs.values()].filter(i => i.state === 'connected').length;
        setStatus("No MIDI devices (" + ins + " in / " + outs + " out)", false);
        document.getElementById("connectBtn").innerText = "Connect";
    }
}

function setStatus(text, connected) {
    document.getElementById("statusText").innerText = text;
    document.getElementById("statusIndicator").classList.toggle("connected", connected);
}

// ======================================================================
//  INCOMING MIDI (bidireccional)
// ======================================================================
function onMIDIMessage(e) {
    const [status, d1, d2] = e.data;
    if (window.SusTest) SusTest.incoming(e.data);
    if (status >= 0x80 && status <= 0x9F) Virtual.external(status & 0x0F, d1, status >= 0x90 && d2 > 0);

    if ((status & 0xF0) === 0x90 && d2 > 0) {
        const played = Object.keys(CHANNEL).find(k => CHANNEL[k] === (status & 0x0F));
        if (played) Pitch.partPlayed(played);
    }

    Virtual.fromCasio(e.data);

    if (status >= 0xB0 && status <= 0xBF) {
        const ch   = status & 0x0F;
        const part = Object.keys(CHANNEL).find(k => CHANNEL[k] === ch);
        if (!part) return;
        // Reset All Controllers (CC121) clears RPN coarse tuning on many devices.
        // Re-assert the global pitch so U1/U2/L cannot drift apart.
        if (d1 === 121 || d1 === 120) invalidateSentProfile(part);
        if (d1 === 121 || d1 === 120) Pitch.reassert('cc' + d1, 120);
        // The Casio transmits its own RPN (e.g. coarse tune) when a Registration is recalled
        // (MIDI Implementation 7.23): put OCTAVE/TRANSPOSE back. Ignore it for 600 ms after our own
        // send so a possible echo can never start a loop.
        if ((d1 === 100 || d1 === 101) && Date.now() - (Pitch.status().last?.at || 0) > 600) Pitch.reassert('casio-rpn', 300);
        if (d1 === 7 && Virtual.owns(part)) { if (d2) { midiOutput?.send([0xB0 | ch, 7, 0]); Mixer.setVolume(part, d2); } return; } // the Casio stays at 0 on that layer
        if (d1 === 7 && !Mixer.externalVolume(part, d2)) return;
        if (d1 === 7) Virtual.cc(part, 7, d2);
        if (d1 === 0) { pendingBank[part] = d2; }
        if (d1 === 32) { pendingLSB[part] = d2; }
        // Only on the part it came from: a part can have the pedal off on the Casio (User's Guide ES-47).
        if (d1 === 64) { physCC64[part] = d2; if (d2 < 64 && appPedal[part]) releaseAppPedal(part); }
        if (d1 !== 64 && d1 !== 72 && d1 !== 0 && d1 !== 32 && d1 !== 11) eqState[part][d1] = d2;
        if (d1 === 7) markVolumeManual(part, d2); // volume moved on the keyboard
        if (part === activePart) {
            const ctrl = EQ_CONTROLS.find(c => c.cc === d1);
            if (ctrl) {
                if (ctrl.type === 'switch') {
                    eqDom(d1).switches.forEach(btn => {
                        btn.innerText = d2 > 63 ? 'ON' : 'OFF';
                        btn.classList.toggle('sus-on', d2 > 63);
                    });
                } else {
                    beginEqProgrammatic();
                    eqDom(d1).faders.forEach(f => { f.value = d2; });
                }
                eqDom(d1).vals.forEach(valEl => {
                    valEl.innerText = ctrl.type === 'switch' ? (d2 > 63 ? 'ON' : 'OFF') : formatVal(ctrl.label, d2);
                });
                refreshEq();
            }
        }
    }

    if (status >= 0xC0 && status <= 0xCF) {
        const ch = status & 0x0F;
        const part = Object.keys(CHANNEL).find(k => CHANNEL[k] === ch);
        if (!part) return;
        invalidateSentProfile(part); // PC resets the Casio CCs
        // A Program Change resets the channel's Coarse Tuning. Re-assert OCTAVE/TRANSPOSE for every PC,
        // not only when the tone is found in the app's list (scheduleProfile below runs only then).
        Pitch.afterProgramChange('casio-pc');

        // When moving directly on the Casio keyboard, clear any active filter
        // so the user can immediately see and browse the COMPLETE list of all 764 tones!
        const ts = window.toneSearch?.[part];
        if (ts && ts.searchEl && ts.searchEl.value) {
            ts.searchEl.value = '';
            ts.searchEl.dispatchEvent(new Event('input'));
        }

        const pc = d1;
        const bank = pendingBank[part] ?? 0;
        const lsb = pendingLSB[part] ?? 0;
        let pcOpt = selectToneInList(part, d => d.bank === bank && (d.lsb === lsb || lsb === 0) && d.program === pc, false);
        if (!pcOpt) {
            pcOpt = selectToneInList(part, d => d.bank === bank && d.program === pc, false);
        }
        if (!pcOpt) {
            // Fallback if Bank MSB was not sent prior to PC
            pcOpt = selectToneInList(part, d => d.program === pc, false);
        }
        if (pcOpt) {
            // Automatically switch active UI view to this part so the screen reflects what you're playing on the Casio
            setActivePart(part);

            const pcCat = pcOpt.parentElement?.tagName === 'OPTGROUP'
                ? pcOpt.parentElement.label
                : (activeCategories[part] || 'PIANO');
            scheduleProfile(part, pcCat);
        }
    }
}

// ======================================================================
//  INIT
// ======================================================================

function initApp() {
    buildEQ();          // also seeds eqState defaults
    initToneSearch();
    Mixer.init();
    Virtual.init();
    initQuickControls();
    initGlobalTuning();
    initPresets();
    initArranger();

    // Load saved settings if any, then start auto-save
    // First run (no saved state): apply the category profile of the default tones
    loadToneEQ();
    // The Room comes first: the EQ of the startup tones depends on it. Legacy Spanish keys go to English.
    const _envMigrate = { 'Estudio': 'Studio', 'Vivo': 'Live', 'Sala': 'Hall' };
    let _savedEnv = localStorage.getItem('casioEnv');
    if (_savedEnv) {
        if (_envMigrate[_savedEnv]) { _savedEnv = _envMigrate[_savedEnv]; localStorage.setItem('casioEnv', _savedEnv); }
        currentEnv = _savedEnv;
    }
    if (!loadAppState()) ['U1','U2','L'].forEach(part => applySmartProfile(part));
    setInterval(saveAppState, 1000);

    // On desktop Chrome, MIDI doesn't require a user gesture -- init right away.
    // On Android Chrome, requestMIDIAccess needs a user gesture to show the permission dialog.
    const isAndroid = /android/i.test(navigator.userAgent);
    if (!isAndroid) {
        midiInitAttempted = true;
        initMIDI();
    }
    document.addEventListener("click", () => {
        if (!midiInitAttempted) { midiInitAttempted = true; initMIDI(); }
        // Pre-init AudioContext on first gesture so Virtual is ready immediately
        if (window.pcSynth && typeof window.pcSynth._audio === 'function') window.pcSynth._audio();
    }, { once: true });

    const _tsel = document.getElementById('midiTransport');
    if (_tsel) {
        try { _tsel.value = localStorage.getItem('casioMidiTransport') || 'auto'; } catch (e) {}
        _tsel.addEventListener('change', () => {
            try { localStorage.setItem('casioMidiTransport', _tsel.value); } catch (e) {}
            _forceMidiResync = true; invalidateSentProfile();
            if (midiAccess) reconnectMIDI();
        });
    }
    const handleConnectClick = () => {
        midiInitAttempted = true;
        _forceMidiResync = true; invalidateSentProfile();
        if (midiAccess) reconnectMIDI(); else initMIDI();
    };
    document.getElementById("connectBtn")?.addEventListener("click", handleConnectClick);
    document.getElementById("btnConnectMidi")?.addEventListener("click", handleConnectClick);

    // Silence all hanging notes (MIDI All Sound Off / All Notes Off / Damper Off)
    const silenceAll = () => {
        ['U1', 'U2', 'L'].forEach(part => {
            const ch = CHANNEL[part];
            physCC64[part] = 0; releaseAppPedal(part);
            if (midiOutput) {
                midiOutput.send([0xB0 | ch, 120, 0]); // All Sound Off
                midiOutput.send([0xB0 | ch, 123, 0]); // All Notes Off
                midiOutput.send([0xB0 | ch, 64,  0]); // Damper Off
            }
        });
        Virtual.releaseAll();
        Virtual.dropHeld();
        window.pcSynth?.stopAll();
    };
    window.silenceAll = silenceAll;
    document.getElementById("btnSilence")?.addEventListener("click", silenceAll);

    // EQ Reset Button
    document.getElementById('btnResetEQ')?.addEventListener('click', () => resetEQ());

    // View Navigation Logic
    const activateView = (targetId) => {
        if (!targetId) return;
        const viewEl = document.getElementById(targetId);
        if (!viewEl) return;
        document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
        const tab = document.querySelector(`.nav-tab[data-target="${targetId}"]`)
            || (targetId === 'view-library' ? document.getElementById('btnOpenLibrary') : null);
        if (tab) { tab.classList.add('active'); tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } // phone: the tab bar scrolls
        document.querySelectorAll('.app-view').forEach(v => {
            v.classList.toggle('active', v.id === targetId);
        });
        if (window.RepertorioApp?._tocPlace) window.RepertorioApp._tocPlace();
    };

    const urlView = new URLSearchParams(window.location.search).get('view');
    if (urlView) {
        activateView(urlView.startsWith('view-') ? urlView : `view-${urlView}`);
    } else if (Math.min(screen.width, screen.height) < 600 && innerHeight > innerWidth) {
        activateView('view-library'); // upright phone: song sheets, no Casio; on its side it opens the Mixer
    }

    document.querySelectorAll('.nav-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
            if (!e.currentTarget.dataset.target) return; // external links / handled separately
            const targetId = e.currentTarget.dataset.target;
            activateView(targetId);
            const shortView = targetId.replace(/^view-/, '');
            const u = new URL(window.location.href);
            u.searchParams.set('view', shortView);
            history.replaceState(null, '', u.toString());
        });
    });

    // Graphs button — opens in a new browser window
    document.getElementById('btnOpenGraphs')?.addEventListener('click', () => {
        window.open('http://localhost:7979', '_blank', 'width=1400,height=900');
    });

    // Theme Toggle Logic
    const envSel = document.getElementById('envSelector');
    if (envSel) {
        envSel.value = currentEnv;
        envSel.addEventListener('change', (e) => {
            currentEnv = e.target.value;
            localStorage.setItem('casioEnv', currentEnv);
            // Reapply profiles to all parts (applySmartProfile already sends the CCs --
            // no pushAllToKeyboard here: it would re-send Program Changes and force the tones)
            ['U1', 'U2', 'L'].forEach(part => {
                if (activeCategories[part]) applySmartProfile(part, activeCategories[part], true);
            });
            // Re-send CC72 on every part -- a ~57-CC burst from 3xapplySmartProfile
            // triggers the CT-S500 hardware controller reset multiple times.
            resyncAllSustain();
            switchEQ(activePart);
        });
    }

    // BYPASS EQ: A/B a tone with and without any profile (neutral CCs, GM default sends).
    const btnBypass = document.getElementById('btnEqBypass');
    if (btnBypass) {
        const paintBypass = () => {
            btnBypass.classList.toggle('on', eqBypass);
            btnBypass.setAttribute('aria-pressed', eqBypass);
            btnBypass.textContent = eqBypass ? 'Bypass: on' : 'Bypass EQ';
        };
        paintBypass();
        btnBypass.addEventListener('click', () => {
            eqBypass = !eqBypass;
            try { localStorage.setItem('casioEqBypass', eqBypass ? '1' : '0'); } catch (e) {}
            paintBypass();
            // A tone change makes the Casio restore each tone's RECOMMENDED cutoff, resonance, attack, release,
            // vibrato and reverb/chorus/delay sends (User's Guide ES-63). Re-sending the tones is therefore the
            // way to reach "the Casio's own sound" (BYPASS on) or a clean base for the profile (BYPASS off).
            // Heads-up: like any tone change, this resets the Casio's SUS time.
            invalidateSentProfile();
            ['U1', 'U2', 'L'].forEach(part => {
                const t = currentTone[part];
                if (t && !Virtual.owns(part)) changeTone(part, t.bank, t.lsb, t.program);
            });
            setTimeout(() => {
                ['U1', 'U2', 'L'].forEach(part => {
                    if (activeCategories[part] && (!eqBypass || Virtual.owns(part))) applySmartProfile(part, activeCategories[part]);
                });
                if (eqBypass) applyMixHierarchy(); // BYPASS = every volume at 100 (hand-made volumes are kept)
                switchEQ(activePart);
                Pitch.afterProgramChange('bypass');
            }, 700);
        });
    }

    const btnThemeToggle = document.getElementById('btnThemeToggle');
    if (btnThemeToggle) {
        const savedTheme = localStorage.getItem('casioTheme') || 'dark';
        if (savedTheme === 'light') {
            document.documentElement.setAttribute('data-theme', 'light');
            btnThemeToggle.innerHTML = '<span class="material-symbols-outlined" style="font-size:inherit; vertical-align:middle;">dark_mode</span>';
        }

        btnThemeToggle.addEventListener('click', () => {
            const current = document.documentElement.getAttribute('data-theme') || 'dark';
            const next = current === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            localStorage.setItem('casioTheme', next);
            btnThemeToggle.innerHTML = '<span class="material-symbols-outlined" style="font-size:inherit; vertical-align:middle;">' + (next === 'light' ? 'dark_mode' : 'light_mode') + '</span>';
        });
    }
}

// ======================================================================
//  TONE SEARCH (filterable select)
// ======================================================================

function scheduleSustainResync(part, delays) {
    // Do NOT cancel existing taps — a new burst may arrive while previous taps are still
    // pending (e.g. rapid tone changes). Accumulating ensures CC72 survives every burst.
    delays.forEach(d => {
        const id = setTimeout(() => {
            _pendingSustain[part] = _pendingSustain[part].filter(t => t !== id);
            // Re-assert physical CC64 so a CT-S500 controller reset doesn't clear it
            repeatPedal(part);
        }, d);
        _pendingSustain[part].push(id);
    });
}

function resyncAllSustain() {
    ['U1', 'U2', 'L'].forEach(p => {
        const needsResync = physCC64[p] > 0;
        if (needsResync) scheduleSustainResync(p, SUSTAIN_TAPS);
    });
}

function scheduleProfile(part, catName) {
    volManual[part] = false; // a new tone takes its place in the volume hierarchy
    _pendingProfile[part].forEach(clearTimeout);
    _pendingProfile[part] = [
        setTimeout(() => {
            applySmartProfile(part, catName);
            if (activePart === part) switchEQ(part);
            // Resync AFTER the burst so taps arrive after the CT-S500 hardware reset,
            // not racing with it. Calling before the burst had the first tap (150ms)
            // compete with applySmartProfile -- undefined ordering, unreliable.
            resyncAllSustain();
            // A Program Change (from the keyboard or the app) resets the Casio's
            // per-channel Coarse Tuning. OCTAVE/TRANSPOSE are global, so all three
            // channels must get the same RPN value or one of them drifts in pitch.
            Pitch.reassert('profile');
        }, 150),
        // Late re-assert: the profile burst above can still be draining into the
        // Casio's buffer when the first RPN arrives.
        Pitch.reassert('profile-late', 250),
    ];
}


function initToneSearch() {
    if (typeof db === 'undefined') return;

    const allTones = [];
    db.forEach(cat => {
        cat.tones.forEach(tone => {
            allTones.push({
                id: tone.id, name: tone.name,
                category: cat.category,
                bank: tone.bank, lsb: tone.lsb, program: tone.program,
                label: `${tone.id}. ${tone.name}`
            });
        });
    });

    allTones.push(...Virtual.tones);

    ['U1','U2','L'].forEach(part => {
        const searchEl = document.getElementById('search-' + part);
        const listEl   = document.getElementById('list-' + part);

        function populateList(tones) {
            listEl.innerHTML = '';
            const grouped = {};
            tones.forEach(t => {
                if (!grouped[t.category]) grouped[t.category] = [];
                grouped[t.category].push(t);
            });
            for (const [cat, items] of Object.entries(grouped)) {
                const grp = document.createElement('optgroup');
                grp.label = cat;
                items.forEach(t => {
                    const opt = document.createElement('option');
                    opt.value = JSON.stringify({ id: t.id, name: t.name, bank: t.bank, lsb: t.lsb, program: t.program });
                    opt.text  = t.label;
                    grp.appendChild(opt);
                });
                listEl.appendChild(grp);
            }
        }

        // Startup defaults: U1 -> Piano, U2 -> Pad, L -> String
        if (part === 'U1') searchEl.value = 'Piano';
        if (part === 'U2') searchEl.value = 'Pad';
        if (part === 'L')  searchEl.value = 'String';

        searchEl.addEventListener('input', () => {
            const q = searchEl.value.trim().toLowerCase();
            const tokens = q ? q.split('|').map(s => s.trim()).filter(Boolean) : [];
            populateList(q ? allTones.filter(t => {
                const name = t.name.toLowerCase();
                const cat  = t.category.toLowerCase();
                return tokens.some(k => name.includes(k) || cat.includes(k));
            }) : allTones);
            // Keep the applied tone highlighted if it's in the filtered list (filtering must not "lose" it)
            const cur = currentTone[part];
            listEl.selectedIndex = cur ? [...listEl.options].findIndex(o => JSON.parse(o.value).id === cur.id) : -1;
        });

        searchEl.dispatchEvent(new Event('input'));

        // Expose refs so loadAppState / loadPreset / onMIDIMessage can show all tones
        window.toneSearch[part] = { allTones, populateList, searchEl };

        listEl.addEventListener('change', () => {
            const opt = listEl.options[listEl.selectedIndex];
            if (!opt) return;
            const data = JSON.parse(opt.value);
            const toneName = data.name || opt.text.replace(/^\d+\.\s*/, '');
            currentTone[part] = { ...data, name: toneName, text: opt.text };
            changeTone(part, data.bank, data.lsb, data.program);

            // Extract category and apply smart acoustic profile
            let catName = 'PIANO';
            if (opt.parentElement && opt.parentElement.tagName === 'OPTGROUP') {
                catName = opt.parentElement.label;
            }

            // Sync active EQ view to the track being adjusted so faders update visibly
            setActivePart(part);

            scheduleProfile(part, catName);

            Mixer.refresh();
        });

        // Default: select default tone for each part (U1: 1, U2: 8, L: 24)
        const startupDefaultTones = { U1: 1, U2: 8, L: 24 };
        selectToneInList(part, d => d.id === startupDefaultTones[part], true);
    });
}

// Select a tone in the part's list keeping the current search filter when the tone is in it;
// otherwise the search is cleared so the tone is visible. Updates card labels and category.
function selectToneInList(part, match, keepFilter = false) {
    const listEl = document.getElementById('list-' + part);
    if (!listEl) return null;
    const find = () => [...listEl.options].findIndex(o => {
        try { return match(JSON.parse(o.value), o); } catch(e) { return false; }
    });
    const ts = window.toneSearch?.[part];
    if (!keepFilter && ts && ts.searchEl && ts.searchEl.value) {
        ts.searchEl.value = '';
        ts.searchEl.dispatchEvent(new Event('input'));
    }
    let idx = find();
    if (idx < 0 && ts && ts.searchEl && ts.searchEl.value) {
        ts.searchEl.value = '';
        ts.searchEl.dispatchEvent(new Event('input'));
        idx = find();
    }
    if (idx < 0) return null;
    listEl.selectedIndex = idx;
    const opt = listEl.options[idx];
    if (opt && typeof opt.scrollIntoView === 'function') {
        try { opt.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch(e) {}
    }
    const data = JSON.parse(opt.value);
    const toneName = data.name || opt.text.replace(/^\d+\.\s*/, '');
    currentTone[part] = { ...data, name: toneName, text: opt.text };
    if (opt.parentElement && opt.parentElement.tagName === 'OPTGROUP') {
        activeCategories[part] = opt.parentElement.label;
    }
    Virtual.toneChanged(part);
    Mixer.refresh();
    return opt;
}

// ======================================================================
//  GLOBAL TRANSPOSE & OCTAVE
// ======================================================================
function initGlobalTuning() {
    // The header UI, shortcuts and diagnostics live in pitch.js (single owner).
    Pitch.init();
}

// ======================================================================
//  PER-PART QUICK CONTROLS
// ======================================================================
function initQuickControls() {
    // NOTE: no per-part OCTAVE controls. OCTAVE is global (globalOctave) and
    // drives U1+U2+L together through sendCoarseTuning(). The old per-part
    // oct buttons were removed from the HTML and their handlers here were dead
    // code that still restored a stale tuning[part].oct = -1 on some parts.

}

// ======================================================================
//  PRESETS + GITHUB STORAGE
// ======================================================================
//  ARRANGER CONTROLLER (CT-S500)
// ======================================================================
function initArranger() {
    let isPlaying        = false;
    let bpm              = 120;
    let clockTimer       = null;
    let tapTimes         = [];

    // Accompaniment volumes & mute states
    const accompMute = {
        master: false,
        drums: false,
        bass: false,
        chords: false
    };
    const savedVol = {
        master: 100,
        drums: 100,
        bass: 100,
        chords: 100
    };

    // Category Typical Tempos
    const CAT_SUGGESTED_BPM = {
        '8 Beat': 120, '16 Beat': 96, 'Pop': 118, 'Rock': 128,
        'Dance': 128, 'Jazz': 132, 'Ballad': 72, 'Latin': 124,
        'Waltz': 110, 'March': 116, 'Country': 120, 'World': 105,
        'Ballroom': 122, 'Kids': 115
    };

    function getSuggestedBpm(r) {
        if (!r) return 120;
        const n = (r.name || '').toLowerCase();
        if (n.includes('slow')) return 70;
        if (n.includes('ballad')) return 72;
        if (n.includes('fast') || n.includes('speed')) return 140;
        if (n.includes('disco') || n.includes('techno') || n.includes('house')) return 128;
        if (n.includes('bossa')) return 125;
        if (n.includes('samba')) return 130;
        if (n.includes('waltz')) return 108;
        return CAT_SUGGESTED_BPM[r.cat] || 120;
    }

    // ── Setup Guide Toggle ──────────────────────────────────────
    const helpToggle = document.getElementById('arrangerHelpToggle');
    const helpContent = document.getElementById('arrangerHelpContent');
    const helpIcon = document.getElementById('arrangerHelpIcon');
    helpToggle?.addEventListener('click', () => {
        const isShown = helpContent.style.display !== 'none';
        helpContent.style.display = isShown ? 'none' : 'block';
        if (helpIcon) helpIcon.style.transform = isShown ? 'rotate(0deg)' : 'rotate(180deg)';
    });

    // ── MIDI CLOCK & REALTIME TRANSPORT ─────────────────────────
    function setClockBadge(text) {
        const el = document.getElementById('clockStatusBadge');
        if (el) el.innerText = text;
    }

    function startClock() {
        stopClock();
        const interval = (60000 / bpm) / 24; // 24 pulses per quarter note
        clockTimer = setInterval(() => {
            if (midiOutput) midiOutput.send([0xF8]);
        }, interval);
    }

    function stopClock() {
        if (clockTimer) {
            clearInterval(clockTimer);
            clockTimer = null;
        }
    }

    function setBpm(newBpm) {
        bpm = Math.min(255, Math.max(20, Math.round(newBpm)));
        const el = document.getElementById('bpmVal');
        if (el) el.innerText = bpm;
        if (isPlaying || document.getElementById('chkMidiClock')?.checked) {
            startClock();
        }
    }

    document.getElementById('bpmMinus5')?.addEventListener('click', () => setBpm(bpm - 5));
    document.getElementById('bpmMinus')?.addEventListener('click',  () => setBpm(bpm - 1));
    document.getElementById('bpmPlus')?.addEventListener('click',   () => setBpm(bpm + 1));
    document.getElementById('bpmPlus5')?.addEventListener('click',  () => setBpm(bpm + 5));

    // Tap Tempo
    document.getElementById('btnTapTempo')?.addEventListener('click', () => {
        const now = Date.now();
        if (tapTimes.length && (now - tapTimes[tapTimes.length - 1] > 2500)) {
            tapTimes = [];
        }
        tapTimes.push(now);
        if (tapTimes.length > 5) tapTimes.shift();

        const tapBtn = document.getElementById('btnTapTempo');
        if (tapBtn) {
            tapBtn.style.transform = 'scale(0.92)';
            setTimeout(() => { if (tapBtn) tapBtn.style.transform = ''; }, 100);
        }

        if (tapTimes.length >= 2) {
            const diffs = [];
            for (let i = 1; i < tapTimes.length; i++) {
                diffs.push(tapTimes[i] - tapTimes[i - 1]);
            }
            const avgMs = diffs.reduce((a, b) => a + b, 0) / diffs.length;
            if (avgMs > 0) {
                const calculatedBpm = Math.round(60000 / avgMs);
                setBpm(calculatedBpm);
            }
        }
    });

    document.getElementById('chkMidiClock')?.addEventListener('change', e => {
        if (e.target.checked) {
            startClock();
            setClockBadge(isPlaying ? 'Clock: playing' : 'Clock: tempo only');
        } else {
            if (!isPlaying) {
                stopClock();
                setClockBadge('Clock: standby');
            }
        }
    });

    // START / STOP
    const btnSS = document.getElementById('btnStartStop');
    btnSS?.addEventListener('click', () => {
        if (!midiOutput) return;
        isPlaying = !isPlaying;
        if (isPlaying) {
            startClock();
            midiOutput.send([0xFA]); // Start
            btnSS.querySelector('.icon').innerHTML = '<span class="material-symbols-outlined">stop</span>';
            btnSS.querySelector('.text').innerText = 'Stop';
            btnSS.classList.add('btn-stop');
            btnSS.classList.remove('btn-start');
            setClockBadge('Clock: playing');
        } else {
            if (!document.getElementById('chkMidiClock')?.checked) {
                stopClock();
                setClockBadge('Clock: stopped');
            } else {
                setClockBadge('Clock: tempo only');
            }
            midiOutput.send([0xFC]); // Stop
            btnSS.querySelector('.icon').innerHTML = '<span class="material-symbols-outlined">play_arrow</span>';
            btnSS.querySelector('.text').innerText = 'Start / Stop';
            btnSS.classList.remove('btn-stop');
            btnSS.classList.add('btn-start');
        }
    });

    // SYNC START
    document.getElementById('btnSyncStart')?.addEventListener('click', () => {
        if (!midiOutput) return;
        midiOutput.send([0xFA]); // Synchro Start
        startClock();
        setClockBadge('Clock: ready to sync');
    });

    // ── ACCOMPANIMENT MULTI-CHANNEL MIXER ───────────────────────
    function sendAccompanimentCC(channels, val) {
        if (!midiOutput) return;
        channels.forEach(ch => {
            midiOutput.send([0xB0 | ch, 7, val]);
        });
    }

    const ACCOMP_CHANNELS = {
        master: [8, 9, 10, 11, 12, 13, 14, 15], // Ch 9–16
        drums:  [8, 9],                         // Ch 9 & 10
        bass:   [10],                           // Ch 11
        chords: [11, 12, 13, 14, 15]            // Ch 12–16
    };

    function setupAccompSlider(sliderId, valId, muteBtnId, groupKey) {
        const slider  = document.getElementById(sliderId);
        const valSpan = document.getElementById(valId);
        const muteBtn = document.getElementById(muteBtnId);
        if (!slider) return;

        slider.addEventListener('input', () => {
            const v = parseInt(slider.value, 10);
            if (valSpan) valSpan.innerText = v;
            savedVol[groupKey] = v;
            if (accompMute[groupKey]) {
                accompMute[groupKey] = false;
                muteBtn?.classList.remove('muted');
                if (muteBtn) muteBtn.innerText = 'Mute';
            }
            sendAccompanimentCC(ACCOMP_CHANNELS[groupKey], v);
        });

        muteBtn?.addEventListener('click', () => {
            accompMute[groupKey] = !accompMute[groupKey];
            if (accompMute[groupKey]) {
                savedVol[groupKey] = parseInt(slider.value, 10) || 100;
                slider.value = 0;
                if (valSpan) valSpan.innerText = 0;
                muteBtn.classList.add('muted');
                muteBtn.innerText = 'Muted';
                sendAccompanimentCC(ACCOMP_CHANNELS[groupKey], 0);
            } else {
                const restored = savedVol[groupKey] || 100;
                slider.value = restored;
                if (valSpan) valSpan.innerText = restored;
                muteBtn.classList.remove('muted');
                muteBtn.innerText = 'Mute';
                sendAccompanimentCC(ACCOMP_CHANNELS[groupKey], restored);
            }
        });
    }

    setupAccompSlider('rhythmVol',       'rhythmVolVal',       'muteAccompMaster', 'master');
    setupAccompSlider('volAccompDrums',  'volAccompDrumsVal',  'muteAccompDrums',  'drums');
    setupAccompSlider('volAccompBass',   'volAccompBassVal',   'muteAccompBass',   'bass');
    setupAccompSlider('volAccompChords', 'volAccompChordsVal', 'muteAccompChords', 'chords');

    // ── FACTORY RHYTHM LIST & DIAL HUD ──────────────────────────
    let activeRhythm = null;

    function selectRhythm(r) {
        activeRhythm = r;
        const suggestedBpm = getSuggestedBpm(r);

        const titleEl = document.getElementById('activeRhythmTitle');
        if (titleEl) {
            titleEl.innerHTML = `[${String(r.id).padStart(3, '0')}] ${r.name} <span style="font-size:12px; color:var(--accent); font-weight:600;">(${r.cat})</span>`;
        }

        const dialTipEl = document.getElementById('activeRhythmDialTip');
        if (dialTipEl) {
            dialTipEl.innerHTML = `Set on the Casio dial: <span style="font-size:15px; background:var(--input-bg); padding:2px 6px; border-radius:4px; border:1px solid var(--accent);">${String(r.id).padStart(3, '0')}</span>`;
        }

        const sugVal = document.getElementById('suggestedBpmVal');
        if (sugVal) sugVal.innerText = suggestedBpm;

        // Keep legacy badge for compatibility
        const legacyBadge = document.getElementById('activeRhythmBadge');
        if (legacyBadge) {
            legacyBadge.innerText = `SELECTED: [${String(r.id).padStart(3, '0')}] ${r.name} (${r.cat})`;
            legacyBadge.style.display = 'block';
        }
    }

    document.getElementById('btnApplySuggestedBpm')?.addEventListener('click', () => {
        if (!activeRhythm) return;
        const sBpm = getSuggestedBpm(activeRhythm);
        setBpm(sBpm);
    });

    function buildRhythmList(filter = '', cat = 'ALL') {
        const list = document.getElementById('rhythmList');
        if (!list || !window.RAW_RHYTHMS) return;

        const items = RAW_RHYTHMS.filter(r => {
            const matchCat = cat === 'ALL' || r.cat === cat;
            const matchQ   = r.name.toLowerCase().includes(filter.toLowerCase());
            return matchCat && matchQ;
        });

        list.innerHTML = '';
        items.forEach(r => {
            const div = document.createElement('div');
            div.className = 'rhythm-item';
            div.innerHTML = `<span class="rhythm-num">${String(r.id).padStart(3, '0')}</span><span class="rhythm-name">${r.name}</span><span class="rhythm-cat">${r.cat}</span>`;
            div.addEventListener('click', () => {
                document.querySelectorAll('.rhythm-item').forEach(d => d.classList.remove('active'));
                div.classList.add('active');
                selectRhythm(r);
            });
            list.appendChild(div);
        });
    }

    function buildCatFilter() {
        const sel = document.getElementById('rhythmCatFilter');
        if (!sel || !window.RAW_RHYTHMS) return;
        const cats = ['ALL', ...new Set(RAW_RHYTHMS.map(r => r.cat))];
        sel.innerHTML = cats.map(c => `<option value="${c}">${c}</option>`).join('');
        sel.addEventListener('change', () => buildRhythmList(
            document.getElementById('rhythmSearch')?.value || '', sel.value
        ));
    }

    buildCatFilter();
    buildRhythmList();

    // Default selection to first rhythm
    if (window.RAW_RHYTHMS && window.RAW_RHYTHMS.length > 0) {
        selectRhythm(window.RAW_RHYTHMS[0]);
    }

    document.getElementById('rhythmSearch')?.addEventListener('input', e => {
        buildRhythmList(e.target.value, document.getElementById('rhythmCatFilter')?.value || 'ALL');
    });
}

// ======================================================================
//  MIDI SEND HELPERS
// ======================================================================
function sendCC(part, cc, value) {
    if (!midiOutput && !window.pcSynth) return;
    const ch = CHANNEL[part];

    // CC72 (Release Time) belongs to the Casio's own sustain: MIDI Implementation 7.13 says it
    // "will be changed when sustain is used". Sending it overwrote the release the keyboard set
    // for its sustain and cut it on every profile / environment / tone change. It is therefore
    // never sent to the keyboard (guard kept in case a future caller adds one); only Virtual gets it.
    if (cc === 72) {
        Virtual.cc(part, cc, value);
        return;
    }


    if (cc === 7) value = Mixer.gate(part, value); // mute / solo
    // A layer with a Virtual sound: every control goes to Virtual and the Casio stays silent on it.
    const mine = Virtual.owns(part);
    if (midiOutput && (!mine || cc === 7)) midiOutput.send([0xB0 | ch, cc, mine ? 0 : value]);
    Virtual.cc(part, cc, value);
}

function changeTone(part, msb, lsb, pc) {
    Virtual.toneChanged(part);
    if (Virtual.owns(part)) return Virtual.prepareCasio(part);
    if (!midiOutput) return;
    const ch = CHANNEL[part];
    midiOutput.send([0xB0 | ch, 0x00, msb]);
    midiOutput.send([0xB0 | ch, 0x20, lsb || 0]);
    midiOutput.send([0xC0 | ch, pc]);
    if (typeof invalidateSentProfile === 'function') invalidateSentProfile(part); // PC resets the Casio CCs
    // PC resets the channel's RPN tuning on the Casio — re-assert the global pitch
    Pitch.afterProgramChange('tone-change');
    // Re-assert the physical pedal so tone changes never drop a held sustain
    if (physCC64[part] > 0) {
        scheduleSustainResync(part, [30, 120, 300, 700]);
    }
}

function pushAllToKeyboard(skipTones = false) {
    // Tones first, CCs after a delay: a burst of CCs before/around the Program Change
    // overflows the Casio's MIDI buffer and makes it drop the tone change.
    if (!skipTones) {
        ['U1','U2','L'].forEach(part => {
            const t = currentTone[part];
            if (t) changeTone(part, t.bank, t.lsb, t.program);
        });
    }
    setTimeout(() => {
        ['U1','U2','L'].forEach(part => {
            EQ_CONTROLS.forEach(ctrl => {
                if (PERFORMANCE_CCS.has(ctrl.cc)) return; // live-state -- never force on reconnect
                if (eqBypass && PROFILE_CCS.has(ctrl.cc) && !Virtual.owns(part)) return; // BYPASS = the Casio's own recommended values
                sendCC(part, ctrl.cc, eqState[part][ctrl.cc] !== undefined ? eqState[part][ctrl.cc] : ctrl.def);
            });
            sendCC(part, 10, 64); // PAN is not an app control: always centred on connect
            repeatPedal(part);
        });
        // OCTAVE/TRANSPOSE after the burst so they are not lost in the queue.
        Pitch.reassert('connect');
        Pitch.afterProgramChange('connect');
    }, skipTones ? 0 : 150);
    resyncAllSustain();
}


function debugMidiPorts() {
    if (!midiAccess) { alert('MIDI not yet initialized. Touch screen to retry.'); return; }
    let msg = 'Inputs:\n';
    for (let i of midiAccess.inputs.values()) msg += '- ' + i.name + ' (' + i.state + ')\n';
    msg += '\nOutputs:\n';
    for (let o of midiAccess.outputs.values()) msg += '- ' + o.name + ' (' + o.state + ')\n';
    alert(msg || 'No MIDI ports found.');
}
document.querySelector('.status-badge')?.addEventListener('click', () => {
    midiInitAttempted = true; // prevent double init from the document {once} listener
    if (midiAccess) reconnectMIDI(); else initMIDI();
});
function _getSavedToneId(part) {
    return currentTone[part]?.id ?? 0;
}


// --- VIRTUAL SOUND (pcSynth) -- SpessaSynth: AudioWorklet (thread separado), SF2 nativo ---
window.pcSynth = null;
window.sf2Ready = false;

// IndexedDB helpers for SF2 cache
function sf2OpenIDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('casioPcSynth', 1);
        req.onupgradeneeded = e => e.target.result.createObjectStore('sf2cache');
        req.onsuccess = e => resolve(e.target.result);
        req.onerror = reject;
    });
}
async function sf2SaveCache(name, buffer) {
    try { const db = await sf2OpenIDB(); db.transaction('sf2cache','readwrite').objectStore('sf2cache').put({name,buffer},'sf2'); } catch(e) {}
}
async function sf2LoadCache() {
    try {
        const db = await sf2OpenIDB();
        return await new Promise((res, rej) => {
            const r = db.transaction('sf2cache','readonly').objectStore('sf2cache').get('sf2');
            r.onsuccess = e => res(e.target.result || null); r.onerror = rej;
        });
    } catch { return null; }
}

// Reusable AudioContext + WorkletSynthesizer instance
let spessaCtx = null;
let spessaSynth = null;

async function sf2Init(source, name) {
    const statusEl = document.getElementById('sf2-status');
    if (statusEl) statusEl.innerHTML = '<span style="color:var(--accent);">Loading…</span>';
    try {
        // Local bundle on purpose: the CDN build pulled the latest spessasynth_core and broke the synth (v368).
        const { WorkletSynthesizer } = await import('./spessasynth_lib.min.js');

        if (!spessaCtx) spessaCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (!spessaCtx._workletAdded) {
            await spessaCtx.audioWorklet.addModule('./spessasynth_processor.min.js');
            spessaCtx._workletAdded = true;
        }

        if (!spessaSynth) spessaSynth = new WorkletSynthesizer(spessaCtx);

        // Load SF2 buffer
        let sf2Buffer;
        if (source instanceof ArrayBuffer) {
            sf2Buffer = source;
        } else if (source instanceof File) {
            sf2Buffer = await source.arrayBuffer();
        } else {
            const res = await fetch(source);
            if (!res.ok) throw new Error('SF2 fetch failed: ' + source);
            sf2Buffer = await res.arrayBuffer();
        }

        // The synth never answers for a damaged file, so reject it here (RIFF header + complete length).
        const head = sf2Buffer.byteLength > 12 ? new DataView(sf2Buffer) : null;
        if (!head || head.getUint32(0) !== 0x52494646 || head.getUint32(4, true) + 8 > sf2Buffer.byteLength) throw new Error('Invalid or incomplete SF2 file');
        await spessaSynth.soundBankManager.addSoundBank(sf2Buffer, 'main');
        await spessaSynth.isReady;

        // The volume of each layer is CC7 on its channels. The curve after it leaves normal levels alone and
        // rounds off what goes over the top (many loud notes at once), with no added delay.
        // Disconnect the previous gain node first to avoid parallel audio paths on SF2 reload.
        if (window.pcSynth?._master) { try { window.pcSynth._master.disconnect(); } catch(e) {} }
        const masterGain = spessaCtx.createGain(), analyser = spessaCtx.createAnalyser();
        analyser.fftSize = 2048;
        spessaSynth.connect(masterGain);
        // Warm stereo convolution reverb for Virtual (AUDIO IN on the Casio has no reverb of its own).
        // Parallel 0 ms dry path: the send of each layer -> preDelay (22 ms) -> convolver (early reflections + tail) -> HPF 180 Hz -> LPF 4.8 kHz -> masterGain.
        const convolver = spessaCtx.createConvolver();
        const preDelay = spessaCtx.createDelay(0.1);
        preDelay.delayTime.value = 0.022;
        const revHPF = spessaCtx.createBiquadFilter();
        revHPF.type = 'highpass'; revHPF.frequency.value = 180;
        const revLPF = spessaCtx.createBiquadFilter();
        revLPF.type = 'lowpass'; revLPF.frequency.value = 4800;
        // The Reverb fader rules it: 0 is dry and its usual 40 is a send of 0.28.
        const send = v => 0.28 * v / 40;
        const len = Math.floor(spessaCtx.sampleRate * 2.4), ir = spessaCtx.createBuffer(2, len, spessaCtx.sampleRate);
        {
            const earlyMs = [[11, 0.35], [19, 0.28], [27, 0.22], [37, 0.18], [49, 0.14], [63, 0.10]];
            for (let ch = 0; ch < 2; ch++) {
                const d = ir.getChannelData(ch); let lp = 0;
                const jitter = ch === 0 ? 0 : 2.5;
                earlyMs.forEach(([ms, amp]) => {
                    const idx = Math.floor(((ms + jitter) / 1000) * spessaCtx.sampleRate);
                    if (idx < len) d[idx] += amp * (Math.random() > 0.5 ? 1 : -1);
                });
                for (let i = 0; i < len; i++) {
                    const env = Math.pow(1 - i / len, 2.7);
                    lp = lp * 0.76 + (Math.random() * 2 - 1) * 0.24;
                    d[i] += lp * env * 0.85;
                }
            }
            convolver.buffer = ir;
        }
        // Each layer has its own send: the engine gives every channel its own output (1 + channel; 0 is its effects), and a
        // layer has channels n, n + 3 and n + 6. The reverb inside the engine is off, or there would be two.
        const layerSends = [0, 1, 2].map(n => {
            const g = spessaCtx.createGain();
            g.gain.value = send(40);
            [n, n + 3, n + 6].forEach(c => spessaSynth.worklet.connect(g, 1 + c));
            g.connect(preDelay);
            return g;
        });
        spessaSynth.setSystemParameter('reverbGain', 0);
        preDelay.connect(convolver);
        convolver.connect(revHPF);
        revHPF.connect(revLPF);
        revLPF.connect(masterGain);
        if (!spessaCtx._limiter) {
            const RANGE = 4, KNEE = 0.7, pre = spessaCtx.createGain(), curve = new Float32Array(8193), shaper = spessaCtx.createWaveShaper();
            curve.forEach((_, i) => {
                const x = (i / 4096 - 1) * RANGE, a = Math.abs(x);
                curve[i] = Math.sign(x) * (a <= KNEE ? a : KNEE + (0.98 - KNEE) * Math.tanh((a - KNEE) / (0.98 - KNEE)));
            });
            pre.gain.value = 1 / RANGE;
            shaper.curve = curve;
            pre.connect(shaper).connect(spessaCtx.destination);
            spessaCtx._limiter = pre;
        }
        masterGain.connect(spessaCtx._limiter);
        masterGain.connect(analyser);

        // Sampled Steinway grand (smplr, a fixed copy in this app). It downloads its samples the first time it is used and
        // keeps them on this device. Its bus gives it the level of the Virtual piano, the Cutoff and its own reverb send.
        const GRAND_GAIN = 0.42;
        const grandBus = spessaCtx.createGain(), grandTone = spessaCtx.createBiquadFilter(), grandSend = spessaCtx.createGain();
        grandBus.gain.value = GRAND_GAIN; grandTone.type = 'lowpass'; grandTone.frequency.value = 20000; grandSend.gain.value = send(40);
        grandBus.connect(grandTone);
        grandTone.connect(masterGain); grandTone.connect(grandSend); grandSend.connect(preDelay);
        // Only good downloads are kept: a failed one would leave the piano without that sample for ever.
        const samples = { fetch: async url => {
            const box = await caches.open('smplr').catch(() => null), saved = await box?.match(url);
            if (saved?.ok) return saved;
            const res = await fetch(url);
            if (res.ok) await box?.put(url, res.clone()).catch(() => {});
            return res;
        } };
        let grandInst = null, grandPromise = null, grandVol = 100, grandRelease = 0.5;
        const grand = {
            get ready() { return !!grandInst; },
            ensure() {
                if (grandInst || grandPromise) return grandPromise;
                grandPromise = (async () => {
                    const { SplendidGrandPiano } = await import('./smplr.min.js');
                    const p = new SplendidGrandPiano(spessaCtx, { destination: grandBus, ...(window.caches ? { storage: samples } : {}) });
                    await p.ready;
                    p.output.setVolume(grandVol);
                    grandInst = p;
                    Mixer.refresh();
                })().catch(e => { console.error('SplendidGrand load error:', e); grandPromise = null; });
                return grandPromise;
            },
            noteOn(note, vel) {
                if (spessaCtx.state === 'suspended') spessaCtx.resume();
                if (!grandInst) { this.ensure(); return; }
                grandInst.start({ note, velocity: Math.min(127, Math.max(1, vel)), ampRelease: grandRelease });
            },
            noteOff(note) { grandInst?.stop(note); },
            setVol(v) { grandVol = Math.min(127, Math.max(0, Math.round(v))); grandInst?.output.setVolume(grandVol); },
            // The faders it follows besides the volume. 64 is the neutral Cutoff and Release (SUS on the Casio raises it).
            applyCC(cc, v) {
                const t = spessaCtx.currentTime;
                if (cc === 74) grandTone.frequency.setTargetAtTime(v >= 64 ? 20000 : 400 * 50 ** (v / 64), t, 0.02);
                else if (cc === 91) grandSend.gain.setTargetAtTime(send(v), t, 0.02);
                else if (cc === 72) grandRelease = Math.min(6, 0.5 * 2 ** ((v - 64) / 16));
            },
            stopAll() { grandInst?.stop({ time: 0 }); } // a time before the note began cuts it at once, without its release
        };

        window.pcSynth = {
            _synth: spessaSynth, _ctx: spessaCtx,
            _master: masterGain, analyser, grand,
            get synth() { return { ctx: spessaCtx }; },
            noteOn(channel, note, velocity) {
                if (spessaCtx.state === 'suspended') spessaCtx.resume();
                spessaSynth.noteOn(channel, note, Math.min(127, Math.max(1, velocity)));
            },
            noteOff(channel, note) {
                spessaSynth.noteOff(channel, note);
            },
            programChange(channel, prog, bank = 0) {
                spessaSynth.controllerChange(channel, 0, bank);
                spessaSynth.programChange(channel, prog);
            },
            addBank(buffer, id) { return spessaSynth.soundBankManager.addSoundBank(buffer, id); },
            removeBank(id) { return spessaSynth.soundBankManager.deleteSoundBank(id); },
            // Silence also cuts the tails: of the reverb (an empty room) and of the grand piano.
            stopAll() {
                spessaSynth.stopAll(true); grand.stopAll();
                const t = spessaCtx.currentTime;
                convolver.buffer = ir;
                grandBus.gain.cancelScheduledValues(t); grandBus.gain.setValueAtTime(0, t); grandBus.gain.setValueAtTime(GRAND_GAIN, t + 0.05);
            },
            setReverb(layer, v) { layerSends[layer].gain.setTargetAtTime(send(v), spessaCtx.currentTime, 0.02); },
            setGain(g) { masterGain.gain.value = g; },
            bend(channel, value) { spessaSynth.pitchWheel(channel, value); },
            fineTune(channel, cents) {
                const msb = Math.max(0, Math.min(127, Math.round(64 + (Number(cents) || 0) * 64 / 100)));
                spessaSynth.controllerChange(channel, 101, 0);
                spessaSynth.controllerChange(channel, 100, 1);
                spessaSynth.controllerChange(channel, 6, msb);
                spessaSynth.controllerChange(channel, 38, 0);
            },
            applyCC(cc, val, channel) {
                const ch = channel !== undefined ? channel : CHANNEL[activePart];
                spessaSynth.controllerChange(ch, cc, val);
            }
        };
        Virtual.engineReady();
        window.sf2Ready = true;
        Mixer.refresh();
        if (statusEl) {
            statusEl.dataset.sf2loaded = '1';
            const sp = document.createElement('span'); sp.style.color = 'var(--l)';
            sp.textContent = 'Ready: ' + (name || 'soundfont.sf2'); // textContent avoids XSS from user filename
            statusEl.innerHTML = ''; statusEl.appendChild(sp);
        }
        return true;
    } catch(err) {
        console.error('SF2 init error:', err);
        if (statusEl) statusEl.innerHTML = '<span style="color:var(--text-muted);">Could not load the Virtual sound</span>';
        return false;
    }
}

// Auto-load SF2: IndexedDB cache -> local soundfont.sf2
(async () => {
    const statusEl = document.getElementById('sf2-status');
    const cached = await sf2LoadCache();
    // Before v403 a file chosen by the player replaced the sounds of Virtual: now it is one more sound.
    if (cached && cached.name !== 'soundfont.sf2') await Virtual.addFiles([{ name: cached.name, arrayBuffer: async () => cached.buffer }]);
    else if (cached && await sf2Init(cached.buffer, cached.name)) return;
    try {
        if (statusEl) statusEl.innerHTML = '<span style="color:var(--accent);">Downloading…</span>';
        const res = await fetch('./soundfont.sf2');
        if (!res.ok) throw new Error('SF2 fetch failed: ' + res.status);
        const buffer = await res.arrayBuffer();
        await sf2SaveCache('soundfont.sf2', buffer); // before sf2Init: the synth takes ownership of the buffer
        await sf2Init(buffer, 'soundfont.sf2');
        return;
    } catch(err) { console.error('SF2 load error:', err); }
    if (statusEl && !statusEl.dataset.sf2loaded) statusEl.innerHTML = '<span style="color:var(--text-muted);">Could not load the Virtual sound</span>';
})();

// Mobile Web Audio API fix: AudioContext MUST be resumed via user gesture
['click', 'touchstart', 'touchend'].forEach(evt => {
    document.addEventListener(evt, () => {
        if (window.pcSynth && window.pcSynth.synth && window.pcSynth.synth.ctx && window.pcSynth.synth.ctx.state === 'suspended' && Virtual.power) {
            window.pcSynth.synth.ctx.resume();
        }
    }, { once: false, passive: true });
});
// Start application (DOM ready check)
if (document.readyState === 'loading') {
    document.addEventListener("DOMContentLoaded", initApp);
} else {
    initApp();
}


// ======================================================================
//  SUSTAIN TEST -- find which message class cuts a sustain held on the Casio.
//  Each button sends ONE kind of traffic with the current values (no audible
//  change). The log also shows what the Casio itself sends back (CC64 / CC120 /
//  CC121 / CC123 / Program Change) so a reset by the keyboard is visible.
// ======================================================================
const SusTest = (() => {
    const lines = [];
    let sent = 0;
    const t0 = () => new Date().toLocaleTimeString('en-US', { hour12: false }) + '.' + String(Date.now() % 1000).padStart(3, '0');
    function log(s) {
        lines.push(t0() + '  ' + s);
        while (lines.length > 14) lines.shift();
        const el = document.getElementById('susLog');
        if (el) el.textContent = lines.join('\n');
    }
    function counted(fn, label) {
        if (!midiOutput) { log('no MIDI output -- connect the Casio first'); return; }
        const orig = midiOutput.send.bind(midiOutput);
        let n = 0;
        midiOutput.send = m => { n++; return orig(m); };
        try { fn(); } finally { midiOutput.send = orig; }
        log('SENT ' + label + ' (' + n + ' msgs) -- did the sustain cut?');
    }
    function incoming(d) {
        const st = d[0] & 0xF0, ch = (d[0] & 0x0F) + 1;
        if (st === 0xB0 && [64, 120, 121, 123].includes(d[1])) log('CASIO CC' + d[1] + '=' + d[2] + ' ch' + ch);
        else if (st === 0xC0) log('CASIO Program Change ' + d[1] + ' ch' + ch);
    }
    function init() {
        const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
        on('susT1', () => counted(() => sendCC('U1', 74, eqState.U1[74] ?? 64), '1 CC (cutoff, U1)'));
        on('susT2', () => counted(() => EQ_CONTROLS.forEach(c => {
            if (PERFORMANCE_CCS.has(c.cc)) return;
            sendCC('U1', c.cc, eqState.U1[c.cc] !== undefined ? eqState.U1[c.cc] : c.def);
        }), 'EQ burst U1'));
        on('susT3', () => counted(() => { const t = currentTone.U1; if (t) changeTone('U1', t.bank, t.lsb, t.program); else log('U1 has no tone selected'); }, 'same tone U1 (bank+PC)'));
        on('susT4', () => counted(() => Pitch.sendNow('sustain-test'), 'pitch RPN (first channel counted; the other two follow 10-20 ms later)'));
        on('susT5', () => counted(() => ['U1', 'U2', 'L'].forEach(p => { if (activeCategories[p]) applySmartProfile(p, activeCategories[p]); }), 'profile on U1+U2+L'));
        on('susT6', () => {
            const v = eqState.U1[74] ?? 64;
            counted(() => sendCC('U1', 74, Math.min(127, v + 8)), 'cutoff ' + v + ' -> ' + Math.min(127, v + 8) + ' (U1)');
            setTimeout(() => counted(() => sendCC('U1', 74, v), 'cutoff back to ' + v + ' (U1)'), 500);
        });
        on('susT7', () => counted(() => sendCC('U1', 91, eqState.U1[91] ?? 40), 'reverb same value (U1)'));
        on('susT8', () => counted(() => sendCC('U1', 64, 127), 'CC64 = 127 (U1)'));
        on('susT9', () => counted(() => sendCC('U1', 64, 0), 'CC64 = 0 (U1)'));
        on('susT10', () => counted(() => { if (midiOutput) midiOutput.send([0xB0 | CHANNEL.U1, 72, 100]); }, 'RAW CC72 = 100 (U1) -- the app never sends this'));
        [['susT11', 'U1'], ['susT12', 'U2'], ['susT13', 'L']].forEach(([id, p]) =>
            on(id, () => counted(() => { if (activeCategories[p]) applySmartProfile(p, activeCategories[p]); else log(p + ' has no category'); }, 'profile on ' + p + ' only')));
        log('ready');
    }
    return { init, incoming };
})();
window.SusTest = SusTest;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => SusTest.init()); else SusTest.init();
