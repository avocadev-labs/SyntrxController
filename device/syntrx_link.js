// SYNTRX II link overlay for the SYNTRX II Controller (Max jsui, ES5). Covers the whole device with ignoreclick on:
// transparent while the SYNTRX II is reachable, a translucent grey veil plus "NOT CONNECTED" while it is not. The
// controls underneath stay usable either way.
//
// Where the state comes from (freshest wins, every POLL_MS):
//  1. "link <state>" straight from node (Node -> patch outlets have been unreliable in Live, so this is a bonus),
//  2. the link file node rewrites every probe: LINK_DIR/link-<id>.json = {"state": ..., "updated": <epoch ms>},
//  3. when neither is fresh (node not running): port presence from [midiinfo], i.e. "DOREMiDi" or "SYNTRX II" listed.
// inlet 0: id <token> (once, from a "---" message box: unique per device instance) | link <state> |
//          clear / append <name> ([midiinfo] output) | badge <x> (COMPACT/WIDE moves the badge with its section)
// outlet 0: node ("linkid <token>", repeated so a late-starting node still learns it)   outlet 1: bang -> [midiinfo]
inlets = 1;
outlets = 2;

var POLL_MS = 2000;
var STALE_MS = 6000;                            // a link state older than this is ignored (three missed probes)
var LINK_DIR = "/private/tmp/syntrx-controller";  // must match LINK_DIR in lib/config.js
var PORT_NAMES = ["DOREMiDi", "SYNTRX II"];     // the cable the SYNTRX hangs on, or its MIDI Identity port
var VEIL = [0.45, 0.45, 0.45, 0.45];
var BADGE = { x: 720, y: 4, w: 112, h: 16, color: [0.85, 0.15, 0.12, 0.92], text: "NOT CONNECTED" };  // DIAGNOSTICS header row

var S = { id: null, link: null, ports: [], collecting: [], state: "checking" };

if (typeof mgraphics !== "undefined") {
    mgraphics.init();
    mgraphics.relative_coords = 0;
    mgraphics.autofill = 0;
}
if (typeof Task === "function") {
    var pollTask = new Task(poll, this);
    pollTask.interval = POLL_MS;
    pollTask.repeat();
}

function id(token) {
    S.id = String(token).replace(/[^A-Za-z0-9_-]/g, "");
    poll();
}

function link(state) {
    S.link = { state: String(state), at: Date.now() };
    refresh();
}

function clear() { S.collecting = []; }

function badge(x) {
    if (BADGE.x === Number(x)) return;
    BADGE.x = Number(x);
    if (S.state === "disconnected" && typeof mgraphics !== "undefined") mgraphics.redraw();
}

function append() { S.collecting.push(Array.prototype.slice.call(arguments).join(" ")); }

function poll() {
    if (S.id) outlet(0, "linkid", S.id);
    outlet(1, "bang");                          // [midiinfo] answers synchronously with clear + append ...
    S.ports = S.collecting;
    var stored = readLinkFile();
    if (stored && (!S.link || stored.at > S.link.at)) S.link = stored;
    refresh();
}

function refresh() {
    var state = decide(S.link, S.ports, Date.now());
    if (state === S.state) return;
    S.state = state;
    if (typeof mgraphics !== "undefined") mgraphics.redraw();
}

/** Pure: the overlay state from the latest link report and the visible MIDI port names. */
function decide(latest, ports, now) {
    if (latest && now - latest.at < STALE_MS) return latest.state;
    for (var i = 0; i < ports.length; i++) {
        if (PORT_NAMES.indexOf(ports[i]) >= 0) return "connected";
    }
    return "disconnected";
}

function readLinkFile() {
    if (!S.id || typeof File !== "function") return null;
    var f = new File(LINK_DIR + "/link-" + S.id + ".json", "read");
    if (!f.isopen) return null;
    var text = f.readstring(Math.max(1, f.eof));
    f.close();
    try {
        var parsed = JSON.parse(text);
        return { state: String(parsed.state), at: Number(parsed.updated) };
    } catch (e) {
        return null;                            // caught mid-write: the next poll reads it
    }
}

function paint() {
    if (S.state !== "disconnected") return;
    mgraphics.set_source_rgba(VEIL);
    mgraphics.rectangle(0, 0, mgraphics.size[0], mgraphics.size[1]);
    mgraphics.fill();
    var x = BADGE.x;
    mgraphics.set_source_rgba(BADGE.color);
    mgraphics.rectangle_rounded(x, BADGE.y, BADGE.w, BADGE.h, 6, 6);
    mgraphics.fill();
    mgraphics.select_font_face("Ableton Sans Bold");
    mgraphics.set_font_size(10);
    var size = mgraphics.text_measure(BADGE.text);
    mgraphics.set_source_rgba(1, 1, 1, 1);
    mgraphics.move_to(x + (BADGE.w - size[0]) / 2, BADGE.y + (BADGE.h + size[1]) / 2 - 2);
    mgraphics.show_text(BADGE.text);
}

if (typeof module !== "undefined") module.exports = { id: id, link: link, clear: clear, append: append, poll: poll, badge: badge,
    decide: decide, paint: paint, S: S, LINK_DIR: LINK_DIR, STALE_MS: STALE_MS };
