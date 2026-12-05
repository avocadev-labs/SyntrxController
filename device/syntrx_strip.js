// SYNC strip readout of the SYNTRX II Controller (Max jsui, ES5): bar.beat and the unit-state word, plus the RUN
// lamp (a panel next to the BPM box, coloured through outlet 0). Used in the device and, larger, in the PERF window.
// Shared colour language of the hardware devices: red = playing, green = confirmed, amber = pending, grey = off; a
// hollow outline = assumed. The SYNTRX II cannot reply, so its state words are always assumed (hollow) except
// "pending", which is this device's own queue (RESYNC waiting for the bar).
// inlet 0: lamp <colour> <fill|hollow> | barbeat <bar> <beat> | unit <word> <colour> <fill|hollow>
// outlet 0: "bgcolor r g b a" / "bordercolor r g b a" -> the RUN lamp panel
inlets = 1;
outlets = 1;

var COLOURS = { red: [0.85, 0.15, 0.12, 1], green: [0.2, 0.72, 0.33, 1], amber: [0.95, 0.62, 0.1, 1],
    grey: [0.62, 0.62, 0.62, 1] };
var SECTION = [0.13, 0.13, 0.13, 1];      // section background (build_device.py SECTION): a hollow lamp's fill
var WHITE = [0.95, 0.95, 0.95, 1];
var DARK = [0.09, 0.09, 0.09, 1];
var MIN_TEXT = 12;                        // state words are at least 12 px (readability floor)
var FONT = "Ableton Sans Bold";

var S = { barbeat: "-.-", word: "UNKNOWN", colour: "grey", fill: "hollow" };

if (typeof mgraphics !== "undefined") {
    mgraphics.init();
    mgraphics.relative_coords = 0;
    mgraphics.autofill = 0;
}

function colour(name) { return COLOURS[name] || COLOURS.grey; }

function lamp(name, fill) {
    var c = colour(String(name));
    outlet(0, ["bordercolor"].concat(c));
    outlet(0, ["bgcolor"].concat(fill === "fill" ? c : SECTION));
}

function barbeat(bar, beat) { update({ barbeat: bar + "." + beat }); }

function unit(word, name, fill) { update({ word: String(word), colour: String(name), fill: String(fill) }); }

/** Applies changes; repaints only when something visible changed. */
function update(changes) {
    var changed = false;
    for (var k in changes) {
        if (S[k] !== changes[k]) { S[k] = changes[k]; changed = true; }
    }
    if (changed && typeof mgraphics !== "undefined") mgraphics.redraw();
    return changed;
}

/** Pure: text size for a box height (never below MIN_TEXT). */
function fontFor(h) { return Math.max(MIN_TEXT, Math.floor(h * 0.6)); }

function paint() {
    var w = mgraphics.size[0], h = mgraphics.size[1];
    var size = fontFor(h);
    mgraphics.select_font_face(FONT);
    mgraphics.set_font_size(size);
    mgraphics.set_source_rgba(WHITE);
    mgraphics.move_to(2, (h + size * 0.7) / 2);
    mgraphics.show_text(S.barbeat);
    var c = colour(S.colour);
    var label = mgraphics.text_measure(S.word);
    var pillW = Math.min(w * 0.62, label[0] + size), pillX = w - pillW - 1;
    mgraphics.rectangle_rounded(pillX, 1, pillW, h - 2, h / 2, h / 2);
    if (S.fill === "fill") {
        mgraphics.set_source_rgba(c);
        mgraphics.fill();
        mgraphics.set_source_rgba(DARK);
    } else {
        mgraphics.set_source_rgba(c);
        mgraphics.set_line_width(1.5);
        mgraphics.stroke();
    }
    mgraphics.move_to(pillX + (pillW - label[0]) / 2, (h + size * 0.7) / 2);
    mgraphics.show_text(S.word);
}

if (typeof module !== "undefined") module.exports = { lamp: lamp, barbeat: barbeat, unit: unit, paint: paint,
    fontFor: fontFor, S: S, COLOURS: COLOURS, MIN_TEXT: MIN_TEXT };
