// Layers together (docs/PLAN.md 4as), in the app page with a fake MIDI output and no Casio connected (it changes tones and Room):
//   await import('/tools/layer-eq-selftest.js?' + Date.now()); await layerEqSelfTest()
window.layerEqSelfTest = (0, eval)(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), parts = ['U1', 'U2', 'L'], ccs = [7, 74, 73, 91], results = [], sent = { U1: {}, U2: {}, L: {} };
    const real = midiOutput, env0 = currentEnv;
    midiOutput = { send: m => { if ((m[0] & 0xF0) === 0xB0) parts.forEach(p => { if (CHANNEL[p] === (m[0] & 15)) sent[p][m[1]] = m[2]; }); }, open: () => Promise.resolve() };
    const get = p => ccs.map(c => eqState[p][c]).join('/');
    const check = (name, got, want) => {
        const synced = parts.every(p => Virtual.isVirtual(currentTone[p].id) || ccs.every(c => sent[p][c] === undefined || sent[p][c] === eqState[p][c]));
        results.push({ ok: got === want && synced, name, got, want, synced });
    };
    const tones = async (a, b, c) => { for (const [i, id] of [a, b, c].entries()) if (id && currentTone[parts[i]]?.id !== id) { Mixer.assign(parts[i], id, true); await wait(260); } };
    const env = async v => { const e = document.getElementById('envSelector'); e.value = v; e.dispatchEvent(new Event('change')); await wait(300); };
    const fader = async (p, cc, v) => { switchEQ(p); await wait(300); const f = document.querySelector('.eq-fader[data-cc="' + cc + '"]'); f.dispatchEvent(new Event('pointerdown')); f.value = v; f.dispatchEvent(new Event('input')); f.dispatchEvent(new Event('change')); f.dispatchEvent(new Event('pointerup')); await wait(60); };
    const own = (id, e) => { for (const c of db) for (const t of c.tones) if (t.id === id) return getToneEnvPreset(t, c.category, e || currentEnv); };
    try {
        if (eqBypass) { document.getElementById('btnEqBypass').click(); await wait(600); }
        await env('Studio');
        await tones(4, 8, 24); // other tones first: a preset loaded before keeps its EQ on the same tone
        await tones(1, 490, 271);
        const P = own(1);
        check('the piano keeps its own profile', get('U1'), [100, P[74], P[73], P[91]].join('/'));
        check('a pad follows the piano', get('U2'), [78, 64, 64, P[91]].join('/'));
        check('strings follow the piano', get('L'), [88, 64, 64, P[91]].join('/'));
        await tones(1, 8, 24);
        check('ADV PIANO PAD beside a piano', get('U2'), [78, 64, 64, P[91]].join('/'));
        check('STRINGS PIANO beside a piano', get('L'), [78, 64, 64, P[91]].join('/'));
        await tones(1, 8, 271);
        check('strings follow the piano, not ADV PIANO PAD', get('L'), [88, 64, 64, P[91]].join('/'));
        await tones(490, 8, 215);
        const M = own(8), W = own(490);
        check('ADV PIANO PAD with a pad and a bass is the main voice', get('U2'), [100, M[74], M[73], M[91]].join('/'));
        check('the pad follows ADV PIANO PAD', get('U1'), [78, 64, 64, Math.min(W[91], M[91])].join('/'));
        await tones(490, 271, 215);
        check('a pad alone with strings and a bass keeps its profile', ccs.slice(1).map(c => eqState.U1[c]).join('/'), [W[74], W[73], W[91]].join('/'));
        await tones(1, 490, 271);
        await env('Hall');
        const H = own(1, 'Hall');
        check('Room Hall: the pad goes with the piano', get('U2'), [78, 64, 64, H[91]].join('/'));
        await env('Studio');
        await fader('U2', 91, 77); await fader('U2', 73, 80);
        await tones(4); check('EQ made by hand stays when the piano changes', get('U2'), '78/64/80/77');
        await tones(215); check('and when there is no piano', [eqState.U2[73], eqState.U2[91]].join('/'), '80/77');
        await tones(1);
        const saved = JSON.stringify(toneEQ[490]?.Studio);
        check('only what was moved is saved', saved, JSON.stringify({ 73: 80, 91: 77 }));
        switchEQ('U2'); resetEQ(); await wait(300);
        check('Reset EQ', get('U2') + ' ' + JSON.stringify(toneEQ[490]?.Studio), [78, 64, 64, P[91]].join('/') + ' undefined');
        document.getElementById('btnEqBypass').click(); await wait(700);
        check('Bypass: volumes', parts.map(p => eqState[p][7]).join('/'), '100/100/100');
        document.getElementById('btnEqBypass').click(); await wait(700);
        check('Bypass off', get('U2'), [78, 64, 64, P[91]].join('/'));
        const full = Object.fromEntries(parts.map((p, i) => [p, { ...own([1, 490, 271][i]) }]));
        loadPreset({ _v: APP_STATE_VERSION, eqState: full, environment: 'Studio', tones: { U1: 1, U2: 490, L: 271 } }); await wait(700);
        check('a preset sounds as it was saved', get('U2'), [78, W[74], W[73], W[91]].join('/'));
        await env('Hall'); check('an old preset in another Room takes the new profile', get('U2'), [78, 64, 64, H[91]].join('/'));
        await env('Studio');
        Mixer.assign('U1', 490, true); await wait(300); Mixer.assign('U2', 1, true); await wait(300);
        check('layers swapped', get('U1') + ' ' + get('U2'), [78, 64, 64, P[91]].join('/') + ' ' + [100, P[74], P[73], P[91]].join('/'));
    } finally { if (currentEnv !== env0) await env(env0); midiOutput = real; }
    return { passed: results.filter(r => r.ok).length + '/' + results.length, failed: results.filter(r => !r.ok) };
})`);
