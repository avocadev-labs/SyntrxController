// Computer-keyboard play mode of the SYNTRX II Controller (Max "js", ES5). Shift + Enter (or the KEYS button) toggles
// it; Live's computer-MIDI-keyboard layout then plays the SYNTRX through node ("kbd <note> <velocity>", 0 = release):
// A W S E D F T G Y H U J K O L P ; ' = C up to F an octave higher, Z / X = octave down / up. A note sounds until its
// key is released; key repeat is ignored. Typed keys reach a Max for Live device only while it has focus.
// inlet 0: keydown <code> | keyup <code> (patcher [key] / [keyup]) | shift <0|1> ([modifiers]) | toggle | mode <0|1>
// outlet 0: node ("kbd <note> <vel>")   outlet 1: "set <0|1>" -> the KEYS button   outlet 2: "set <text>" -> status
inlets = 1;
outlets = 3;

var KEY_ENTER = 13;
var BASE = 48;                  // C2 in Live's naming: the SYNTRX keyboard's middle range
var OCTAVE = 12;
var LAYOUT = {a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15,
    ";": 16, "'": 17};
var NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

var S = { on: false, shift: false, base: BASE, held: {} };

function shift(v) { S.shift = !!Number(v); }

function keydown(code) {
    if (code === KEY_ENTER && S.shift) { mode(S.on ? 0 : 1); return; }
    if (!S.on) return;
    var ch = String.fromCharCode(code).toLowerCase();
    if (ch === "z" || ch === "x") { octave(ch === "x" ? OCTAVE : -OCTAVE); return; }
    if (!(ch in LAYOUT) || S.held[ch] !== undefined) return;
    var note = S.base + LAYOUT[ch];
    if (note > 127) return;
    S.held[ch] = note;                  // the note that sounded is the one released, whatever the octave is by then
    outlet(0, "kbd", note, 100);
    status("KEYS " + name(note));
}

function keyup(code) {
    var ch = String.fromCharCode(code).toLowerCase();
    if (S.held[ch] === undefined) return;
    outlet(0, "kbd", S.held[ch], 0);
    delete S.held[ch];
}

/** The KEYS button. */
function toggle() { mode(S.on ? 0 : 1); }

function mode(v) {
    S.on = !!Number(v);
    if (!S.on) releaseAll();
    outlet(1, "set", S.on ? 1 : 0);
    status(S.on ? "KEYS on: A W S E D… play, Z/X octave (" + name(S.base) + ")" : "KEYS off · Shift+Enter");
}

function octave(by) {
    S.base = Math.max(0, Math.min(127 - OCTAVE, S.base + by));
    status("KEYS octave " + name(S.base));
}

function releaseAll() {
    for (var ch in S.held) outlet(0, "kbd", S.held[ch], 0);
    S.held = {};
}

function name(n) { return NAMES[n % 12] + (Math.floor(n / 12) - 2); }
function status(text) { outlet(2, "set", text); }

if (typeof module !== "undefined") module.exports = { shift: shift, keydown: keydown, keyup: keyup, toggle: toggle,
    mode: mode, S: S };
