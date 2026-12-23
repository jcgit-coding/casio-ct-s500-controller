/* TOKEN QR (v396) -- passes the GitHub token from one device to another: one shows it as a QR code, the other reads it
   with the camera. The code is drawn here and read here: the token never goes to a server or into an address. */
const QrCode = (() => {
    // ISO/IEC 18004, byte mode, error correction M, versions 1 to 9 (up to 180 bytes).
    const TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292], EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22], BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5];
    const ALIGN = [0, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];
    const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2,
        (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
    const mul = (a, b) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >> 7) * 0x11D); z ^= ((b >> i) & 1) * a; } return z; };

    function ecc(data, n) {
        const gen = Array(n).fill(0); gen[n - 1] = 1;
        for (let i = 0, root = 1; i < n; i++, root = mul(root, 2)) for (let j = 0; j < n; j++) gen[j] = mul(gen[j], root) ^ (gen[j + 1] || 0);
        const rem = Array(n).fill(0);
        for (const b of data) { const f = b ^ rem.shift(); rem.push(0); gen.forEach((g, i) => { rem[i] ^= mul(g, f); }); }
        return rem;
    }

    function codewords(bytes, v) {
        const room = TOTAL[v] - EC[v] * BLOCKS[v], bits = [], put = (n, len) => { for (let i = len - 1; i >= 0; i--) bits.push((n >> i) & 1); };
        put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8));
        put(0, Math.min(4, room * 8 - bits.length));
        while (bits.length % 8) bits.push(0);
        const data = [];
        for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
        for (let pad = 0xEC; data.length < room; pad ^= 0xEC ^ 0x11) data.push(pad);
        const n = BLOCKS[v], short = room / n | 0, long = room % n, blocks = [];
        for (let i = 0, at = 0; i < n; i++) { const len = short + (i >= n - long ? 1 : 0); blocks.push(data.slice(at, at += len)); }
        const checks = blocks.map(b => ecc(b, EC[v])), out = [];
        for (let i = 0; i <= short; i++) blocks.forEach(b => { if (i < b.length) out.push(b[i]); });
        for (let i = 0; i < EC[v]; i++) checks.forEach(c => out.push(c[i]));
        return out;
    }

    function penalty(m) {
        const n = m.length, lines = [...m, ...m.map((_, x) => m.map(r => r[x]))].map(l => l.map(Number).join(''));
        let p = 0;
        for (const l of lines) {
            for (const run of l.match(/0{5,}|1{5,}/g) || []) p += run.length - 2;
            for (let i = 0; i + 11 <= n; i++) if (['10111010000', '00001011101'].includes(l.substr(i, 11))) p += 40;
        }
        for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
        const dark = m.flat().filter(Boolean).length / (n * n);
        return p + Math.floor(Math.abs(dark * 20 - 10)) * 10;
    }

    // Rows of true (dark) / false.
    function make(text) {
        const bytes = [...new TextEncoder().encode(text)];
        let v = 1;
        while (v < 10 && TOTAL[v] - EC[v] * BLOCKS[v] < bytes.length + 2) v++;
        if (v > 9) throw new Error('Too long for a QR code');
        const n = 17 + 4 * v, m = Array.from({ length: n }, () => Array(n).fill(false)), fixed = Array.from({ length: n }, () => Array(n).fill(false));
        const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = !!on; fixed[y][x] = true; } };
        for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
        for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
        const a = ALIGN[v], last = a.length - 1;
        a.forEach((cx, i) => a.forEach((cy, j) => {
            if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }));
        if (v >= 7) {
            let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >> 11) * 0x1F25);
            const b = v << 12 | r;
            for (let i = 0; i < 18; i++) { const x = n - 11 + i % 3, y = i / 3 | 0; set(x, y, b >> i & 1); set(y, x, b >> i & 1); }
        }
        const format = mask => {
            let r = mask; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
            const b = (mask << 10 | r) ^ 0x5412, bit = i => b >> i & 1; // level M is 00
            for (let i = 0; i <= 5; i++) set(8, i, bit(i));
            set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
            for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
            for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
            for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
            set(8, n - 8, 1);
        };
        format(0);
        const cw = codewords(bytes, v);
        let k = 0;
        for (let right = n - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
                const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - i : i;
                if (!fixed[y][x] && k < cw.length * 8) { m[y][x] = !!(cw[k >> 3] >> (7 - (k & 7)) & 1); k++; }
            }
        }
        const flip = mask => m.forEach((row, y) => row.forEach((_, x) => { if (!fixed[y][x] && MASK[mask](x, y) === 0) row[x] = !row[x]; }));
        let best = 0, low = Infinity;
        for (let i = 0; i < 8; i++) { flip(i); format(i); const p = penalty(m); if (p < low) { low = p; best = i; } flip(i); }
        flip(best); format(best);
        return m;
    }
    return { make, ecc };
})();

const TokenQr = (() => {
    const PREFIX = 'casio-token:', SECONDS = 60;
    let box = null, stopAll = () => {};

    // One dialog for both; whatever is running stops when it closes, by any means (Esc arrives as a late close event).
    function shut() { stopAll(); stopAll = () => {}; box.innerHTML = ''; if (box.open) box.close(); }
    function open(title, body) {
        if (!box) {
            box = document.createElement('dialog');
            box.id = 'token-dialog';
            box.setAttribute('aria-labelledby', 'token-title');
            document.body.appendChild(box);
            box.addEventListener('click', e => { if (e.target === box || e.target.closest('[data-close]')) shut(); });
            box.addEventListener('close', () => { if (!box.open) shut(); });
            document.addEventListener('visibilitychange', () => { if (document.hidden && box.open) shut(); });
        }
        box.innerHTML = `<div><h2 id="token-title">${title}</h2>${body}<button type="button" class="btn" data-close>Close</button></div>`;
        box.showModal();
    }
    const say = t => { const p = box.querySelector('[role=status]'); if (p) p.textContent = t; };

    const tell = t => { document.getElementById('syncTokenDisplay').innerText = t; };
    function show() {
        const token = ghPat();
        if (!token) return tell('No token on this device yet. Type it above and press Save first.');
        let m;
        try { m = QrCode.make(PREFIX + token); } catch (e) { return tell('This token is too long for a QR code.'); }
        const n = m.length, path = m.map((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('');
        open('Pass the token to another device', `<p>On the other device open Settings, GitHub, tap <b>Scan QR</b> and point its camera here. Anyone who scans it gets the token, so do not let others photograph it.</p>
            <svg viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="QR code with the GitHub token" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg><p role="status"></p>`);
        let left = SECONDS;
        const tick = () => { if (left <= 0) return shut(); say(`Hides in ${left--} s`); };
        tick();
        const timer = setInterval(tick, 1000);
        stopAll = () => clearInterval(timer);
    }

    async function scan() {
        let closed = false, done = false, stream = null, facing = '';
        open('Scan the token', '<p>On the device that has the token open Settings, GitHub, tap <b>Show QR</b> and point this camera at it.</p><video playsinline muted></video><button type="button" class="btn" data-switch hidden>Switch camera</button><p role="status">Allow the camera to continue.</p>');
        const stop = () => stream?.getTracks().forEach(t => t.stop());
        stopAll = () => { closed = true; stop(); };
        const video = box.querySelector('video'), swap = box.querySelector('[data-switch]');
        const fail = t => { video.hidden = swap.hidden = true; say(t); };
        const cameraId = () => stream.getVideoTracks()[0].getSettings().deviceId;
        // Most tablets cannot have two cameras open: the one in use stops before the other starts.
        async function start(constraints) {
            stop();
            const next = await navigator.mediaDevices.getUserMedia({ video: constraints });
            if (closed || done) return next.getTracks().forEach(t => t.stop());
            stream = next;
            facing = stream.getVideoTracks()[0].getSettings().facingMode || '';
            video.classList.toggle('mirror', facing === 'user'); // only the picture: the code is read unmirrored
            video.srcObject = stream;
            await video.play().catch(() => {});
        }
        const looking = () => say(`Looking for the QR code${{ user: ' with the front camera', environment: ' with the back camera' }[facing] || ''}…`);
        const cameras = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
        swap.addEventListener('click', async () => {
            const before = cameraId();
            swap.disabled = true;
            say('Switching camera…');
            try {
                if (facing) await start({ facingMode: facing === 'user' ? 'environment' : 'user' });
                // Webcams do not say which way they face: take the next one in the list.
                if (!closed && !done && cameraId() === before) {
                    const list = await cameras(), at = list.findIndex(d => d.deviceId === before);
                    if (!closed && !done) await start({ deviceId: { exact: list[(at + 1) % list.length].deviceId } });
                }
                if (!closed && !done) looking();
            } catch (e) {
                try {
                    if (!closed && !done) await start({ deviceId: { exact: before } });
                    if (!closed && !done) say('The other camera did not open. Still using this one.');
                } catch (e2) { if (!closed && !done) fail('The camera did not open. Close this and tap Scan QR again.'); }
            }
            swap.disabled = false;
        });
        const formats = 'BarcodeDetector' in window ? await BarcodeDetector.getSupportedFormats().catch(() => []) : [];
        if (closed) return;
        if (!formats.includes('qr_code')) return fail('This browser cannot read QR codes. Use Chrome on an Android phone or tablet, or Configure token.');
        try { await start({ facingMode: 'environment' }); }
        catch (e) { if (!closed) fail(e.name === 'NotFoundError' ? 'No camera found.' : 'Camera blocked. Tap the lock icon next to the address, then Permissions, and allow the camera.'); return; }
        if (closed) return;
        looking();
        cameras().then(list => { if (!closed && !done) swap.hidden = list.length < 2; }).catch(() => {});
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        while (!closed) {
            const codes = await detector.detect(video).catch(() => []);
            if (closed) return;
            const hit = codes.find(c => c.rawValue.startsWith(PREFIX));
            if (hit) {
                done = true;
                stop();
                video.hidden = swap.hidden = true;
                return save(hit.rawValue.slice(PREFIX.length).trim(), () => closed);
            }
            if (codes.length) say('That is not the QR code of this app.');
            await new Promise(r => setTimeout(r, 200));
        }
    }

    async function save(token, closed) {
        say('Checking it with GitHub…');
        let status = 0;
        try { status = (await fetch(`https://api.github.com/repos/${RepertoireSync.repoPath}`, { cache: 'no-store', headers: { Authorization: `token ${token}` }, signal: AbortSignal.timeout(8000) })).status; } catch (e) { /* no internet: keep it anyway */ }
        if (closed()) return; // closed meanwhile: nothing is saved
        if (status === 401) return say('GitHub does not accept this token. It may have expired: create a new one.');
        setGhPat(token);
        const field = document.getElementById('api-key-github');
        if (field) field.value = token;
        showTokenState();
        say(status ? 'Token saved on this device ✓' : 'Token saved on this device ✓ No internet to check it yet.');
        EventsSync.sync();
        syncPush();
    }

    document.getElementById('btnTokenShow').addEventListener('click', show);
    document.getElementById('btnTokenScan').addEventListener('click', scan);
    return { show, scan };
})();
