// Joystick jsui (syntrx_joystick.js) with mgraphics, MGraphics and Image shimmed: repaints only on change, and the
// housing is rendered once per size into a 2x offscreen image.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

/** A drawing context that records every call; `size` is the box size. */
function recorder(size) {
    const calls = [];
    const pattern = { add_color_stop_rgba: () => {} };
    return new Proxy({ size, calls }, {
        get: (target, key) => (key in target ? target[key]
            : (...args) => { calls.push([key, ...args]); return key.startsWith('pattern_') ? pattern : undefined; }),
        set: (target, key, value) => { target[key] = value; return true; },
    });
}

const screen = recorder([104, 84]);
const offscreens = [];
global.mgraphics = screen;
global.MGraphics = function (w, h) { const m = recorder([w, h]); offscreens.push(m); return m; };
global.Image = function (source) { this.source = source; };
const out = [];
global.outlet = (...a) => out.push(a);
const joystick = require(path.join(__dirname, '..', '..', 'device', 'syntrx_joystick.js'));
const redraws = () => screen.calls.filter((c) => c[0] === 'redraw').length;

test('joystick: repaints only when a value changes', () => {
    screen.calls.length = 0;
    joystick.setx(10); joystick.setx(10); joystick.sety(0);
    assert.equal(redraws(), 1, 'same X twice and the unchanged Y repaint nothing');
    joystick.center(); joystick.center();
    assert.equal(redraws(), 2);
    assert.deepEqual(out, [[0, 64], [1, 64]], 'center outputs once');
});

test('joystick: the housing is drawn once per size, at 2x, then reused', () => {
    screen.calls.length = 0;
    joystick.paint(); joystick.paint();
    assert.equal(offscreens.length, 1, 'one offscreen render for two paints');
    assert.deepEqual(offscreens[0].size, [208, 168]);
    assert.deepEqual(offscreens[0].calls[0], ['scale', 2, 2]);
    assert.ok(offscreens[0].calls.filter((c) => c[0] === 'ellipse').length >= 7, 'bezel, bowl and screws offscreen');
    assert.equal(screen.calls.filter((c) => c[0] === 'image_surface_draw').length, 2);
    assert.deepEqual(screen.calls.find((c) => c[0] === 'scale'), ['scale', 0.5, 0.5], 'drawn back at half size');
    screen.size = [140, 134];
    joystick.onresize();
    joystick.paint();
    assert.equal(offscreens.length, 2, 'a resize re-renders the housing');
    assert.deepEqual(offscreens[1].size, [280, 268]);
});
