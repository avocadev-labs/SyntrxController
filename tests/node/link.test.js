// Link detection: LinkMonitor (Node), LinkFile, the Device wiring, and the overlay jsui (syntrx_link.js) with Max
// globals shimmed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../../device/lib/config');
const { LinkMonitor } = require('../../device/lib/link_monitor');
const { LinkFile } = require('../../device/lib/link_file');
const { Device } = require('../../device/lib/device');
const { TransportLog } = require('../../device/lib/transport_log');

const WINDOW = 5000;
const SYNTRX_CABLE = { uid: 7, online: true, echoInput: true };

test('LinkMonitor: echo within the window = connected; silence after a grace period = disconnected', () => {
    const link = new LinkMonitor(WINDOW);
    assert.equal(link.state(0), 'disconnected', 'no port');
    link.setPort(SYNTRX_CABLE, 1000);
    assert.equal(link.state(2000), 'checking', 'first probe not back yet');
    link.echo(2010);
    assert.equal(link.state(7000), 'connected');
    assert.equal(link.state(7011), 'disconnected', 'synth off or cable moved: echoes stop');
    link.setPort(SYNTRX_CABLE, 8000);
    assert.equal(link.state(8000), 'disconnected', 'a repeated port report does not restart the grace period');
});

test('LinkMonitor: a port change forgets old echoes; going offline is immediate', () => {
    const link = new LinkMonitor(WINDOW);
    link.setPort(SYNTRX_CABLE, 0);
    link.echo(100);
    link.setPort({ ...SYNTRX_CABLE, uid: 8 }, 200);
    assert.equal(link.state(300), 'checking', 'echo from the previous port no longer counts');
    link.echo(400);
    link.setPort({ ...SYNTRX_CABLE, uid: 8, online: false }, 500);
    assert.equal(link.state(500), 'disconnected');
});

test('LinkMonitor: without an echo input, port presence decides, vetoed by a MIDI Identity for another synth', () => {
    const link = new LinkMonitor(WINDOW);
    link.setPort({ uid: 1, online: true, echoInput: false }, 0);
    assert.equal(link.state(60000), 'connected', 'virtual port present');
    link.setPort({ uid: 1, online: true, echoInput: false, assignedTo: 'syntrx' }, 0);
    assert.equal(link.state(60000), 'connected');
    link.setPort({ uid: 1, online: true, echoInput: false, assignedTo: 'D-THING' }, 0);
    assert.equal(link.state(60000), 'disconnected', 'cable assigned to the D-Thing');
});

test('LinkFile: per-instance file, atomic JSON, unsafe tokens cleaned, nothing written before the token', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syntrx-link-'));
    const file = new LinkFile(dir);
    file.write('connected', 1);
    assert.deepEqual(fs.readdirSync(dir), []);
    file.setId('../12 34link');
    file.write('disconnected', 42);
    assert.deepEqual(fs.readdirSync(dir), ['link-1234link.json']);
    assert.deepEqual(JSON.parse(fs.readFileSync(file.file, 'utf8')), { state: 'disconnected', updated: 42 });
    file.remove();
    assert.deepEqual(fs.readdirSync(dir), []);
});

test('Device: probes the selected port every tick, reports link changes once, counts any THRU echo', () => {
    let now = 0;
    const sent = []; const out = [];
    const device = new Device({
        outlet: (...atoms) => out.push(atoms),
        helper: { send: (cmd) => { sent.push(cmd); return true; } },
        transportLog: new TransportLog(fs.mkdtempSync(path.join(os.tmpdir(), 'syntrx-test-'))), config,
        clock: { setTimeout: () => 0, clearTimeout: () => {}, now: () => now },
    });
    const links = () => out.filter((a) => a[0] === 'link').map((a) => a[1]);
    assert.equal(device.linkTick(), 'disconnected');
    assert.deepEqual(sent, [], 'no port: no probe');
    device.helperEvent({ ev: 'selected', name: 'DOREMiDi', uid: 7, online: true, echoInput: true, assignedTo: null });
    now = 2000;
    assert.equal(device.linkTick(), 'checking');
    assert.deepEqual(sent.at(-1), { cmd: 'probe' });
    device.helperEvent({ ev: 'echo', text: 'Activesensing (realtime) [FE]', ms: 3, probe: true });
    now = 4000;
    device.linkTick(); device.linkTick();
    now = 9001;
    device.linkTick();
    assert.deepEqual(links(), ['disconnected', 'checking', 'connected', 'disconnected']);
    device.helperEvent({ ev: 'exit', code: 1 });
    assert.equal(device.link.state(now), 'disconnected', 'helper gone = synth unreachable');
});

// ---------- overlay jsui ----------

const calls = [];
const shim = new Proxy({ size: [1000, 169], text_measure: () => [80, 10] }, {
    get: (target, key) => (key in target ? target[key] : (...args) => calls.push([key, ...args])),
    set: (target, key, value) => { target[key] = value; return true; },
});
global.mgraphics = shim;
/** Max js File, read-only subset. */
global.File = class {
    constructor(file) {
        try { this.text = fs.readFileSync(file, 'utf8'); this.isopen = true; } catch (error) { this.isopen = false; }
        this.eof = this.isopen ? this.text.length : 0;
    }

    readstring(count) { return this.text.slice(0, count); }

    close() { this.isopen = false; }
};
const overlayOut = [];
global.outlet = (...a) => overlayOut.push(a);
const overlay = require(path.join(__dirname, '..', '..', 'device', 'syntrx_link.js'));

test('overlay: fresh link report wins, stale falls back to port presence', () => {
    const now = 100000;
    assert.equal(overlay.decide({ state: 'connected', at: now - 1000 }, [], now), 'connected');
    assert.equal(overlay.decide({ state: 'disconnected', at: now - 1000 }, ['DOREMiDi'], now), 'disconnected');
    assert.equal(overlay.decide({ state: 'connected', at: now - overlay.STALE_MS }, [], now), 'disconnected', 'node silent');
    assert.equal(overlay.decide(null, ['Midihub MH-04DM4S6 A', 'DOREMiDi'], now), 'connected');
    assert.equal(overlay.decide(null, ['SYNTRX II'], now), 'connected', 'MIDI Identity port');
    assert.equal(overlay.decide(null, ['DOREMiDi UMH-30 Port 1'], now), 'disconnected', 'a different DOREMiDi interface');
});

test('overlay: sends its token to node, reads [midiinfo], greys only while disconnected', () => {
    overlay.id('1234link');
    assert.deepEqual(overlayOut.slice(0, 2), [[0, 'linkid', '1234link'], [1, 'bang']]);
    overlay.link('connected');
    calls.length = 0;
    overlay.paint();
    assert.deepEqual(calls, [], 'connected: nothing drawn');
    overlay.link('disconnected');
    overlay.paint();
    const texts = calls.filter((c) => c[0] === 'show_text').map((c) => c[1]);
    assert.deepEqual(texts, ['NOT CONNECTED']);
    assert.deepEqual(calls.find((c) => c[0] === 'rectangle'), ['rectangle', 0, 0, 1000, 169], 'veil covers the device');
    overlay.clear(); overlay.append('DOREMiDi');
    assert.deepEqual(overlay.S.collecting, ['DOREMiDi']);
    overlay.badge(494);
    calls.length = 0;
    overlay.paint();
    assert.equal(calls.find((c) => c[0] === 'rectangle_rounded')[1], 494, 'COMPACT moves the badge with its section');
});

test('overlay: picks up the link file node writes (the path that does not need Node -> patch outlets)', () => {
    const token = `test${process.pid}`;
    const file = new LinkFile(config.LINK_DIR);
    file.setId(token);
    overlay.link('connected');
    overlay.S.link.at = 0;                              // old direct report
    file.write('disconnected', Date.now());
    overlay.id(token);
    file.remove();
    assert.equal(overlay.S.state, 'disconnected');
});
