// SYNC strip: the unit-state model in syntrx_sync.js and its readout jsui syntrx_strip.js (Max globals shimmed).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const calls = [];
global.mgraphics = new Proxy({ size: [144, 20], text_measure: (t) => [t.length * 7, 12] }, {
    get: (target, key) => (key in target ? target[key] : (...args) => calls.push([key, ...args])),
    set: (target, key, value) => { target[key] = value; return true; },
});
const out = [];
global.outlet = (...a) => out.push(a);
global.Task = undefined;
global.LiveAPI = undefined;
const device = path.join(__dirname, '..', '..', 'device');
const sync = require(path.join(device, 'syntrx_sync.js'));
const strip = require(path.join(device, 'syntrx_strip.js'));

const live = { current_song_time: 0, signature_numerator: 4, signature_denominator: 4 };
sync._setSong({ get: (p) => [live[p]], set: () => {} });
const toStrip = () => out.filter((m) => m[0] === 3).map((m) => m[1].join(' '));

test('bar.beat from song time, any signature, tolerant of a metro firing a hair early', () => {
    assert.deepEqual(sync.barBeat(0, 4, 4), [1, 1]);
    assert.deepEqual(sync.barBeat(5, 4, 4), [2, 2]);
    assert.deepEqual(sync.barBeat(7.99, 4, 4), [3, 1], 'just before the beat counts as the beat');
    assert.deepEqual(sync.barBeat(2.5, 6, 8), [1, 6], 'eighth-note beats: 2.5 quarters = 5 eighths');
    assert.deepEqual(sync.barBeat(3, 3, 4), [2, 1]);
});

test('unit word: assumed (hollow) unless our own RESYNC is pending', () => {
    assert.deepEqual(sync.unitWord({ realignAt: null, unit: null }), ['UNKNOWN', 'grey', 'hollow']);
    assert.deepEqual(sync.unitWord({ realignAt: null, unit: 'running' }), ['RUNNING', 'red', 'hollow']);
    assert.deepEqual(sync.unitWord({ realignAt: 8, unit: 'running' }), ['RESYNC', 'amber', 'fill']);
});

test('the strip follows Live only when something sends Start/Stop with it; buttons and RESYNC count', () => {
    sync.arm();
    out.length = 0;
    sync.playing(1);
    assert.deepEqual(toStrip(), ['lamp red fill', 'barbeat 1 1', 'unit UNKNOWN grey hollow'], 'lamp = Live playing');
    sync.playing(0);
    assert.equal(sync.S.unit, null, 'clock off, RUN off: Live stopping says nothing about the SYNTRX');
    sync.transport('start');
    assert.equal(sync.S.unit, 'running', 'START button');
    sync.clockmode(2); sync.clockss(0);
    sync.playing(1); sync.transport('stop'); sync.playing(0);
    assert.equal(sync.S.unit, 'stopped', 'Device clock without START/STOP: the STOP button decides');
    sync.clockmode(1);
    sync.playing(1);
    assert.equal(sync.S.unit, 'running', 'Live Sync sends Start with Live');
    out.length = 0;
    live.current_song_time = 5; sync.beat(); sync.beat();
    assert.deepEqual(toStrip(), ['barbeat 2 2'], 'only changes are sent');
    sync.realign();
    assert.deepEqual(toStrip().pop(), 'unit RESYNC amber fill');
    live.current_song_time = 8; sync.frame();
    assert.deepEqual(toStrip().slice(-2), ['barbeat 3 1', 'unit RUNNING red hollow']);
});

test('sync status lines fit the one-line box (29 characters at 8.5 px in 144 px)', () => {
    out.length = 0;
    sync.link(1); sync.link(0); sync.run(1); sync.run(0); sync.realign();
    sync.playing(0); sync.realign();
    const lines = out.filter((m) => m[0] === 2).map((m) => m[2]);
    assert.ok(lines.length >= 6);
    for (const line of lines) assert.ok(line.length <= 29, line);
});

test('strip jsui: repaints on change only, words at 12 px or more, hollow = stroked outline, lamp colours the panel', () => {
    calls.length = 0;
    strip.unit('RUNNING', 'red', 'hollow'); strip.unit('RUNNING', 'red', 'hollow');
    assert.equal(calls.filter((c) => c[0] === 'redraw').length, 1);
    calls.length = 0;
    strip.paint();
    assert.ok(calls.some((c) => c[0] === 'stroke') && !calls.some((c) => c[0] === 'fill'), 'assumed = outline');
    assert.ok(calls.find((c) => c[0] === 'set_font_size')[1] >= strip.MIN_TEXT);
    assert.deepEqual(calls.filter((c) => c[0] === 'show_text').map((c) => c[1]), ['-.-', 'RUNNING']);
    strip.unit('RESYNC', 'amber', 'fill');
    calls.length = 0;
    strip.paint();
    assert.ok(calls.some((c) => c[0] === 'fill'), 'pending = filled');
    assert.equal(strip.fontFor(80), 48, 'scales up in the PERF window');
    out.length = 0;
    strip.lamp('red', 'fill');
    assert.deepEqual(out, [[0, ['bordercolor', ...strip.COLOURS.red]], [0, ['bgcolor', ...strip.COLOURS.red]]]);
});
