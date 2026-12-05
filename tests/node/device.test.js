// Unit tests for the Node side of the device. Run: node --test tests/node
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../../device/lib/config');
const { Device } = require('../../device/lib/device');
const { TrackMidiParser } = require('../../device/lib/midi_parser');
const { TransportLog } = require('../../device/lib/transport_log');
const { HelperClient } = require('../../device/lib/helper_client');

/** Manual timer queue so echo timeouts are deterministic. */
function fakeClock() {
    const timers = new Map(); let id = 0;
    return {
        setTimeout: (fn) => { id += 1; timers.set(id, fn); return id; },
        clearTimeout: (handle) => timers.delete(handle),
        now: () => 0,
        runAll: () => { const pending = [...timers.values()]; timers.clear(); pending.forEach((fn) => fn()); },
    };
}

function makeDevice() {
    const sent = []; const out = []; const clock = fakeClock();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syntrx-test-'));
    const device = new Device({
        outlet: (...atoms) => out.push(atoms),
        helper: { send: (cmd) => { sent.push(cmd); return true; } },
        transportLog: new TransportLog(dir), config, clock,
    });
    return { device, sent, out, clock, dir, last: (key) => [...out].reverse().find((a) => a[0] === key) };
}

test('track MIDI parser forwards documented messages and drops patch-changing ones', () => {
    const parser = new TrackMidiParser(config.BLOCKED_CCS);
    const feed = (bytes) => bytes.map((b) => parser.push(b)).filter(Boolean);
    assert.deepEqual(feed([0x90, 60, 100]), [{ type: 'note', note: 60, velocity: 100 }]);
    assert.deepEqual(feed([62, 90]), [{ type: 'note', note: 62, velocity: 90 }], 'running status');
    assert.deepEqual(feed([0x80, 60, 64]), [{ type: 'note', note: 60, velocity: 0 }]);
    assert.deepEqual(feed([0xB0, 70, 10]), [{ type: 'cc', controller: 70, value: 10 }]);
    assert.deepEqual(feed([0xE0, 0, 0x40]), [{ type: 'bend', value: 0 }]);
    assert.deepEqual(feed([0xB0, 0, 1, 0xB0, 32, 0, 0xC0, 5]), [], 'bank select + program change dropped (patch load)');
    assert.deepEqual(feed([0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7]), [], 'sysex dropped');
    assert.deepEqual(feed([0xF8, 0xFA, 0xFC]), [], 'track realtime ignored');
    assert.deepEqual(feed([0xD0, 50]), [], 'aftertouch not forwarded');
    assert.ok(parser.dropped >= 4);
});

test('controls map to the documented messages on the selected channel', () => {
    const { device, sent } = makeDevice();
    device.setChannel(3);
    sent.length = 0;
    device.joystick('x', 127);
    device.joystick('y', 0);
    device.modWheel(64);
    device.bend(-8192);
    device.keyboard(60, 33);                         // kslider velocity replaced by Velocity param
    device.keyboard(60, 0);
    assert.deepEqual(sent, [
        { cmd: 'cc', channel: 3, controller: 70, value: 127 },
        { cmd: 'cc', channel: 3, controller: 71, value: 0 },
        { cmd: 'cc', channel: 3, controller: 1, value: 64 },
        { cmd: 'bend', channel: 3, value: -8192 },
        { cmd: 'note', channel: 3, note: 60, velocity: 100 },
        { cmd: 'note', channel: 3, note: 60, velocity: 0 },
    ]);
});

test('joystick CC numbers are configurable and repeated values are not resent', () => {
    const { device, sent } = makeDevice();
    device.setCC('x', 20);
    device.joystick('x', 5);
    device.joystick('x', 5);
    device.setCC('y', 21);
    device.joystick('y', 9);
    assert.deepEqual(sent, [
        { cmd: 'cc', channel: 1, controller: 20, value: 5 },
        { cmd: 'cc', channel: 1, controller: 21, value: 9 },
    ]);
});

test('changing channel releases held notes first', () => {
    const { device, sent } = makeDevice();
    device.setChannel(5);
    assert.deepEqual(sent[0], { cmd: 'allNotesOff' });
});

test('test note is C3 vel 100 ch1 for one second', () => {
    const { device, sent, clock } = makeDevice();
    device.testNote();
    assert.deepEqual(sent, [{ cmd: 'note', channel: 1, note: 60, velocity: 100 }]);
    clock.runAll();
    assert.deepEqual(sent[1], { cmd: 'note', channel: 1, note: 60, velocity: 0 });
});

test('status says MIDI Port Connected, never SYNTRX Online', () => {
    const { device, out, last } = makeDevice();
    device.helperEvent({ ev: 'ports', destinations: [{ uid: 7, name: 'DOREMiDi' }], selected: { uid: 7, name: 'DOREMiDi', online: true } });
    device.helperEvent({ ev: 'selected', uid: 7, name: 'DOREMiDi', online: true, echoInput: true });
    assert.deepEqual(last('status'), ['status', 'MIDI Port Connected']);
    device.helperEvent({ ev: 'selected', uid: 7, name: 'DOREMiDi', online: false, echoInput: false });
    assert.deepEqual(last('status'), ['status', 'MIDI Port Offline']);
    assert.ok(!out.flat().some((atom) => /online/i.test(String(atom)) && /syntrx/i.test(String(atom))), 'never claims the synth is online');
    assert.deepEqual(out.filter((a) => a[0] === 'portmenu').slice(0, 3), [['portmenu', 'clear'], ['portmenu', 'append', 'DOREMiDi'], ['portmenu', 'set', 0]]);
});

test('diagnostics: transmitted is not received; echo upgrades hardware status, timeout says not verifiable', () => {
    const { device, clock, last } = makeDevice();
    device.helperEvent({ ev: 'sent', text: 'CC70 = 1 ch1 [B0 46 01]', status: 0, time: 0 });
    assert.match(last('diag').join(' '), /not proof of receipt|hw/);
    device.helperEvent({ ev: 'echo', text: 'CC70 = 1 ch1 [B0 46 01]', ms: 3.0999999999999996 });
    assert.match(last('diag')[2], /THRU echo 3.1 ms.*not a synth reply/);
    device.helperEvent({ ev: 'sent', text: 'Start (realtime) [FA]', status: 0, time: 0 });
    clock.runAll();
    assert.match(last('diag')[2], /No THRU echo/);
    device.helperEvent({ ev: 'sent', text: 'x', status: -1, time: 0, note: 'no MIDI port connected' });
    assert.match(last('diag')[2], /FAILED no MIDI port connected/);
});

test('choosing a port selects it in the helper and saves it to the set', () => {
    const { device, sent, last } = makeDevice();
    device.helperEvent({ ev: 'ports', destinations: [{ uid: 1, name: 'Midihub A' }, { uid: 9, name: 'DOREMiDi' }], selected: null });
    device.choosePort(1);
    assert.deepEqual(sent.at(-1), { cmd: 'select', uid: 9, name: 'DOREMiDi' });
    assert.deepEqual(last('portsave'), ['portsave', 'DOREMiDi', 9]);
    sent.length = 0;
    device.restorePort('DOREMiDi', 9);
    assert.equal(sent.length, 0, 'restoring the same port is a no-op');
    device.restorePort('My', 'Cable', 12);
    assert.deepEqual(sent.at(-1), { cmd: 'select', name: 'My Cable', uid: 12 });
});

test('test mode logs transport commands and stores the user verdict', () => {
    const { device, sent, clock, dir, last } = makeDevice();
    device.setTestMode(1);
    device.transport('start');
    assert.deepEqual(sent.at(-1), { cmd: 'realtime', type: 'start' });
    device.helperEvent({ ev: 'sent', text: 'Start (realtime) [FA]', status: 0, time: 0 });
    device.helperEvent({ ev: 'echo', text: 'Start (realtime) [FA]', ms: 2 });
    device.verdict('responds');
    assert.equal(last('verdicts')[1], 'FA responds · FB untested · FC untested');
    const log = fs.readFileSync(path.join(dir, 'transport-tests.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(log[0].kind, 'sent'); assert.equal(log[0].command, 'start'); assert.equal(log[0].echo, true);
    assert.equal(log[1].kind, 'verdict'); assert.equal(log[1].verdict, 'responds');
    device.transport('stop');
    device.helperEvent({ ev: 'sent', text: 'Stop (realtime) [FC]', status: 0, time: 0 });
    clock.runAll();
    device.verdict('no response');
    assert.equal(last('verdicts')[1], 'FA responds · FB untested · FC no response');
    assert.equal(new TransportLog(dir).summary(), 'FA responds · FB untested · FC no response', 'verdicts persist');
    device.transport('bogus');
    assert.deepEqual(sent.at(-1), { cmd: 'realtime', type: 'stop' }, 'unknown transport ignored');
});

test('device clock: beats only in DEVICE mode while playing; Start once, Stop on transport stop', () => {
    const { device, sent } = makeDevice();
    device.playing(1); device.tempo(128);
    device.beat();
    assert.equal(sent.length, 0, 'clock OFF sends nothing');
    device.setClockMode(1);
    device.beat();
    assert.equal(sent.length, 0, "LIVE SYNC mode leaves clock to Live's preferences");
    device.setClockMode(2);
    device.beat(); device.beat();
    assert.deepEqual(sent, [{ cmd: 'beat', bpm: 128, start: true }, { cmd: 'beat', bpm: 128, start: false }]);
    device.playing(0);
    assert.deepEqual(sent.at(-1), { cmd: 'clockStop', stop: true });
    device.beat();
    assert.equal(sent.at(-1).cmd, 'clockStop', 'no beats while stopped');
    device.playing(1); device.setClockTransport(0);
    device.beat();
    assert.deepEqual(sent.at(-1), { cmd: 'beat', bpm: 128, start: false }, 'start/stop with clock can be turned off');
});

test('a blocked clock is reported and restarts cleanly', () => {
    const { device, last } = makeDevice();
    device.setClockMode(2);
    device.helperEvent({ ev: 'clock', state: 'blocked: another clock reaches this port', foreign: true, receivedPerSecond: 48 });
    assert.match(last('clock')[1], /DEVICE · blocked: another clock.*external clock seen \(48\/s\)/);
});

test('ready: lists ports, asks for a dump, falls back to the default cable only without a saved port', () => {
    const a = makeDevice();
    a.device.helperEvent({ ev: 'ready' });
    assert.deepEqual(a.sent, [{ cmd: 'list' }]);
    assert.deepEqual(a.last('dump'), ['dump']);
    a.clock.runAll();
    assert.deepEqual(a.sent.at(-1), { cmd: 'select', name: 'DOREMiDi' });
    const b = makeDevice();
    b.device.helperEvent({ ev: 'ready' });
    b.device.restorePort('Midihub', 'MH-04DM4S6', 'A', 5);
    b.clock.runAll();
    assert.deepEqual(b.sent.at(-1), { cmd: 'select', name: 'Midihub MH-04DM4S6 A', uid: 5 }, 'saved port wins');
});

test('a restarted helper gets the port selected again', () => {
    for (const saved of [null, ['Midihub', 'A', 5]]) {
        const { device, sent, clock } = makeDevice();
        device.helperEvent({ ev: 'ready' });
        if (saved) device.restorePort(...saved);
        clock.runAll();
        const first = sent.filter((c) => c.cmd === 'select').at(-1);
        sent.length = 0;
        device.helperEvent({ ev: 'exit', code: 1 });            // the helper crashed; HelperClient starts a new one
        device.helperEvent({ ev: 'ready' });
        if (saved) device.restorePort(...saved);                // the patcher answers "dump" with the same saved port
        clock.runAll();
        assert.deepEqual(sent.filter((c) => c.cmd === 'select'), [first], 'the new helper process has no port until told');
    }
});

test('track MIDI forwarding can be turned off', () => {
    const { device, sent } = makeDevice();
    [0x90, 64, 80].forEach((b) => device.trackByte(b));
    device.setTrackMidi(0);
    [0x90, 65, 80].forEach((b) => device.trackByte(b));
    assert.deepEqual(sent, [{ cmd: 'note', channel: 1, note: 64, velocity: 80 }, { cmd: 'note', channel: 1, note: 64, velocity: 0 }],
        'note 65 is not forwarded; the held 64 is released at the switch');
});

test('turning track MIDI off releases the notes the track still holds', () => {
    const { device, sent } = makeDevice();
    [0x90, 64, 80, 67, 90].forEach((b) => device.trackByte(b));
    [0x80, 67, 0].forEach((b) => device.trackByte(b));
    device.keyboard(72, 100);                                   // a KEYS note is not the track's: it stays
    sent.length = 0;
    device.setTrackMidi(0);
    assert.deepEqual(sent, [{ cmd: 'note', channel: 1, note: 64, velocity: 0 }], 'only the held track note is released');
    [0x80, 64, 0].forEach((b) => device.trackByte(b));
    device.setTrackMidi(1);
    [60, 100].forEach((b) => device.trackByte(b));
    assert.equal(sent.length, 1, 'running status from before the switch does not survive it');
});

test('a track note held across a channel change is not released twice', () => {
    const { device, sent } = makeDevice();
    [0x90, 64, 80].forEach((b) => device.trackByte(b));
    device.setChannel(2);                                       // the helper releases everything it holds
    sent.length = 0;
    device.setTrackMidi(0);
    assert.deepEqual(sent, []);
});

test('helper client talks to the real syntrx-midi binary', { skip: !fs.existsSync(config.HELPER) && 'helper not built' }, async () => {
    const events = [];
    const client = new HelperClient(config.HELPER, (event) => events.push(event));
    client.start();
    const waitFor = async (pred) => { for (let i = 0; i < 50; i += 1) { if (events.some(pred)) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await waitFor((e) => e.ev === 'ready'), 'ready');
    client.send({ cmd: 'list' });
    assert.ok(await waitFor((e) => e.ev === 'ports' && Array.isArray(e.destinations)), 'ports listed');
    client.send({ cmd: 'note', channel: 1, note: 60, velocity: 100 });   // no port selected: must not transmit
    assert.ok(await waitFor((e) => e.ev === 'sent' && e.status === -1), 'send without a port fails visibly');
    client.send({ cmd: 'cc', channel: 1, controller: 70 });
    assert.ok(await waitFor((e) => e.ev === 'error'), 'invalid command reported');
    client.stop();
});
