// Volume hierarchy self-test (docs/PLAN.md 2.0 C1). Runs in the app page with a fake MIDI output:
//   await import('/tools/mix-volume-selftest.js?' + Date.now()); await mixVolumeSelfTest()
// Goes through the real UI handlers (tone list, EQ fader, environment, BYPASS, preset load).
// Do NOT run it with the keyboard connected: it changes tones and volumes on the page.
window.mixVolumeSelfTest = (0, eval)(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const parts = ['U1', 'U2', 'L'], results = [], realOut = midiOutput;
    let cap = [];
    midiOutput = { send: m => cap.push([...m]), open: () => Promise.resolve() };
    const keyboard = { U1: null, U2: null, L: null };           // last CC7 actually sent, per part
    const drain = () => { cap.forEach(m => { if ((m[0] & 0xF0) === 0xB0 && m[1] === 7) parts.forEach(p => { if (CHANNEL[p] === (m[0] & 15)) keyboard[p] = m[2]; }); }); cap = []; };
    const read = () => { drain(); return { state: parts.map(p => eqState[p][7]).join('/'), sent: parts.map(p => keyboard[p]).join('/'), mixer: parts.map(p => document.querySelector('#card-' + p + ' .mx-val').textContent).join('/') }; };
    const check = (name, want) => { const r = read(); results.push({ name, ok: r.state === want && r.sent === want && r.mixer === want, want, ...r }); };
    const tone = (p, name) => {
        const s = toneSearch[p].searchEl; s.value = ''; s.dispatchEvent(new Event('input'));
        const l = document.getElementById('list-' + p);
        l.selectedIndex = [...l.options].findIndex(o => JSON.parse(o.value).name === name);
        if (l.selectedIndex < 0) throw new Error('tone not found: ' + name);
        l.dispatchEvent(new Event('change'));
    };
    const fader = (p, v) => { switchEQ(p); const f = document.querySelector('.eq-fader[data-cc="7"]'); f.dispatchEvent(new Event('pointerdown')); f.value = v; f.dispatchEvent(new Event('input')); f.dispatchEvent(new Event('change')); f.dispatchEvent(new Event('pointerup')); };
    const env = v => { const e = document.getElementById('envSelector'); e.value = v; e.dispatchEvent(new Event('change')); };
    const env0 = currentEnv;
    try {
        if (eqBypass) { document.getElementById('btnEqBypass').click(); await wait(800); }
        await wait(300); // EQ programmatic guard
        tone('U1', 'STAGE PIANO'); tone('U2', 'WARM PAD'); tone('L', 'STRINGS'); await wait(700);
        check('piano / pad / strings', '100/78/88');
        fader('U2', 60); await wait(50);  check('manual U2 = 60 in the EQ panel', '100/60/88');
        tone('L', 'FINGERED BASS 1'); await wait(700); check('tone change on L keeps manual U2', '100/60/100');
        env(env0 === 'Hall' ? 'Studio' : 'Hall'); await wait(300); check('environment change keeps manual U2', '100/60/100');
        env(env0); await wait(300);
        tone('U2', 'SOFT PAD'); await wait(700); check('own tone change resets U2', '100/78/100');
        document.getElementById('btnEqBypass').click(); await wait(1000); check('BYPASS on = 100 everywhere', '100/100/100');
        document.getElementById('btnEqBypass').click(); await wait(1000); check('BYPASS off = hierarchy again', '100/78/100');
        fader('U1', 50); await wait(50);
        const ids = n => { for (const c of db) for (const t of c.tones) if (t.name === n) return t.id; };
        const snap = JSON.parse(JSON.stringify(eqState)); parts.forEach(p => delete snap[p][7]);
        loadPreset({ _v: APP_STATE_VERSION, eqState: snap, environment: env0, tones: { U1: ids('STAGE PIANO'), U2: ids('WARM PAD'), L: ids('STRINGS') } });
        await wait(700); check('preset load applies the hierarchy', '100/78/88');
        tone('U1', 'WARM PAD'); tone('L', 'WARM PAD'); await wait(700); check('three pads stay at 100', '100/100/100');
    } finally { if (currentEnv !== env0) env(env0); midiOutput = realOut; }
    return { passed: results.filter(r => r.ok).length + '/' + results.length, results };
})`);
