// SYNC (syntrx_sync.js) and KEYS (syntrx_keys.js), the two Max js objects, with Max globals shimmed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const out = [];
global.outlet = (...a) => out.push(a);
global.Task = undefined;
global.LiveAPI = undefined;
const sync = require(path.join(__dirname, '..', '..', 'device', 'syntrx_sync.js'));
const keys = require(path.join(__dirname, '..', '..', 'device', 'syntrx_keys.js'));
const toNode = () => out.filter((m) => m[0] === 0).map((m) => m.slice(1));

const live = { tempo: 120, current_song_time: 0, signature_numerator: 4, signature_denominator: 4, sets: [] };
sync._setSong({ get: (p) => [live[p]], set: (p, v) => { live.sets.push([p, v]); live[p] = v; } });

test('SYNC: nothing before arming; BPM both ways with the link; RUN sends Start/Continue/Stop; RESYNC on the bar', () => {
    sync.playing(1); sync.bpm(130); sync.realign();
    assert.deepEqual([toNode(), live.sets], [[], []], 'not armed');
    sync.playing(0);
    sync.arm();
    out.length = 0;
    sync.onTempo(['tempo', 128]);
    assert.deepEqual(out, [[1, 'set', 128]]);
    sync.bpm(140);
    assert.deepEqual(live.sets.pop(), ['tempo', 140]);
    sync.link(0); sync.bpm(90);
    assert.equal(live.sets.length, 0, 'SYNC BPM off');
    out.length = 0;
    sync.playing(1); sync.playing(0);
    assert.deepEqual(toNode(), [], 'SYNC RUN off by default');
    sync.run(1);
    live.current_song_time = 0; sync.playing(1);
    sync.playing(0);
    live.current_song_time = 6; sync.playing(1);
    assert.deepEqual(toNode(), [['transport', 'start'], ['transport', 'stop'], ['transport', 'continue']]);
    out.length = 0;
    live.current_song_time = 6.5; sync.realign();
    assert.equal(sync.S.realignAt, 8);
    live.current_song_time = 7.9; sync.frame();
    assert.deepEqual(toNode(), []);
    live.current_song_time = 8.02; sync.frame();
    assert.deepEqual(toNode(), [['transport', 'stop'], ['transport', 'start']]);
});

test('KEYS: Shift+Enter toggles; Live layout; key repeat ignored; the sounding note is released; Z/X octave', () => {
    out.length = 0;
    keys.keydown(97);
    assert.deepEqual(toNode(), [], 'off: typing does nothing');
    keys.shift(1); keys.keydown(13); keys.shift(0);
    assert.equal(keys.S.on, true);
    out.length = 0;
    keys.keydown(97); keys.keydown(97);                 // a, repeated
    keys.keydown(120);                                  // x: octave up while A is held
    keys.keyup(97);
    keys.keydown(119);                                  // w = C# one octave up
    assert.deepEqual(toNode(), [['kbd', 48, 100], ['kbd', 48, 0], ['kbd', 61, 100]]);
    out.length = 0;
    keys.toggle();
    assert.deepEqual(toNode(), [['kbd', 61, 0]], 'leaving the mode releases held notes');
    assert.deepEqual(out.find((m) => m[0] === 1), [1, 'set', 0], 'the KEYS button follows');
});
