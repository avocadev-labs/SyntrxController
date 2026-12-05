// SYNC section of the SYNTRX II Controller (Max "js", ES5): Live's tempo both ways, Start/Stop with Live's transport,
// RESYNC on the next bar. Everything goes to node as "transport <start|continue|stop>" (the helper owns the port).
// inlet 0: init | link <0|1> | run <0|1> | bpm <float> | realign | playing <0|1> | beat (Live's quarter-note metro) |
//          clockmode <0 off|1 Live Sync|2 Device> | clockss <0|1> | transport <cmd> (a START/CONTINUE/STOP press)
// outlet 0: node ("transport ...")   outlet 1: "set <bpm>" -> the BPM box   outlet 2: "set <text>" -> status line
// outlet 3: the strip (syntrx_strip.js): "lamp ...", "barbeat <bar> <beat>", "unit <word> <colour> <fill|hollow>"
//
// The unit state is what the SYNTRX is assumed to be doing: it has no MIDI out, so it is never confirmed. It follows
// Live's play/stop whenever something sends Start/Stop with it (SYNC RUN, Clock = Live Sync, or Clock = Device with
// START/STOP), and the last transport button or RESYNC otherwise.
//
// Transport is EXPERIMENTAL on the SYNTRX II (docs/SYNTRX_MIDI.md): Start/Stop act only with CLKS = MIDI, and Start
// sets the last step so the next clock plays step 1, which is what RESYNC relies on. SYNC RUN is off by default:
// Clock = Device with START/STOP, or Live's port Sync, already send Start/Stop, and both together would double them.
inlets = 1;
outlets = 4;

var ARM_MS = 800;               // nothing is sent until this long after load
var FRAME_MS = 20;              // bar-line check interval for RESYNC
var MIN_TEMPO = 20, MAX_TEMPO = 999;
var BEAT_SLACK = 0.02;          // the metro fires on the beat; song time may read a hair before it
var CLOCK_LIVE_SYNC = 1, CLOCK_DEVICE = 2;

var S = { armed: false, link: true, run: false, playing: false, realignAt: null, clockMode: 0, clockStartStop: true,
    unit: null, shown: {} };
var song = null;

function init() {
    S.armed = false;
    if (typeof LiveAPI === "function") {
        song = new LiveAPI(null, "live_set");
        var tempo = new LiveAPI(onTempo, "live_set");
        tempo.property = "tempo";
    }
    if (typeof Task === "function") {
        new Task(arm, this).schedule(ARM_MS);
        var frameTask = new Task(frame, this);
        frameTask.interval = FRAME_MS;
        frameTask.repeat();
    } else {
        arm();
    }
}

function arm() { S.armed = true; }

function link(v) { S.link = !!Number(v); status(S.link ? "BPM box sets Live's tempo" : "BPM box follows Live"); }
function run(v) { S.run = !!Number(v); status(S.run ? "RUN: Live play/stop -> SYNTRX" : "RUN off"); show(); }
function clockmode(v) { S.clockMode = Number(v); }
function clockss(v) { S.clockStartStop = !!Number(v); }

/** The BPM box was changed by hand. */
function bpm(v) {
    if (!S.armed || !S.link || !song) return;
    song.set("tempo", Math.max(MIN_TEMPO, Math.min(MAX_TEMPO, Number(v))));
}

function onTempo(args) {
    if (args[0] === "tempo") outlet(1, "set", Number(args[1]));
}

/** Live's is_playing (from the device's live.observer). */
function playing(v) {
    var on = Number(v) === 1;
    if (on === S.playing) return;
    S.playing = on;
    if (!on) S.realignAt = null;
    if (followsLive()) S.unit = on ? "running" : "stopped";
    show();
    if (!S.armed || !S.run) return;
    outlet(0, "transport", !on ? "stop" : songTime() < 1e-3 ? "start" : "continue");
}

/** A START / CONTINUE / STOP press (the same messages node gets). */
function transport(cmd) {
    S.unit = cmd === "stop" ? "stopped" : "running";
    show();
}

/** Live's quarter-note metro: advance bar.beat. */
function beat() { show(); }

/** True when something sends Start/Stop to the SYNTRX along with Live's transport. */
function followsLive() {
    return S.run || S.clockMode === CLOCK_LIVE_SYNC || (S.clockMode === CLOCK_DEVICE && S.clockStartStop);
}

/** Pure: [word, colour, fill] for the unit state. Everything but our own pending RESYNC is assumed (hollow). */
function unitWord(state) {
    if (state.realignAt !== null) return ["RESYNC", "amber", "fill"];
    if (state.unit === "running") return ["RUNNING", "red", "hollow"];
    if (state.unit === "stopped") return ["STOPPED", "grey", "hollow"];
    return ["UNKNOWN", "grey", "hollow"];
}

/** Pure: [bar, beat] (1-based) at a song time in quarter notes for a time signature. */
function barBeat(time, numerator, denominator) {
    var beatLen = 4 / denominator;
    var beats = Math.floor(time / beatLen + BEAT_SLACK);
    return [Math.floor(beats / numerator) + 1, (beats % numerator) + 1];
}

/** Sends the strip whatever changed: RUN lamp (Live playing), bar.beat, unit word. */
function show() {
    var bb = barBeat(songTime(), signature()[0], signature()[1]);
    var lines = { lamp: S.playing ? ["red", "fill"] : ["grey", "hollow"], barbeat: bb, unit: unitWord(S) };
    for (var k in lines) {
        var key = lines[k].join(" ");
        if (S.shown[k] === key) continue;
        S.shown[k] = key;
        outlet(3, [k].concat(lines[k]));
    }
}

function signature() {
    if (!song) return [4, 4];
    return [Number(song.get("signature_numerator")[0]), Number(song.get("signature_denominator")[0])];
}

/** RESYNC: Stop + Start on Live's next bar line while playing, Stop at once while stopped. */
function realign() {
    if (!S.armed) return;
    if (!S.playing) { outlet(0, "transport", "stop"); S.unit = "stopped"; status("RESYNC: Stop sent"); show(); return; }
    var sig = signature(), barBeats = sig[0] * 4 / sig[1];
    S.realignAt = (Math.floor(songTime() / barBeats) + 1) * barBeats;
    status("RESYNC: waits for the bar");
    show();
}

function frame() {
    if (S.realignAt === null || !song || songTime() < S.realignAt) return;
    outlet(0, "transport", "stop");
    outlet(0, "transport", "start");
    S.realignAt = null;
    S.unit = "running";
    status("RESYNC: restarted on the bar");
    show();
}

function songTime() { return song ? Number(song.get("current_song_time")[0]) : 0; }
function status(text) { outlet(2, "set", text); }

if (typeof module !== "undefined") module.exports = { init: init, arm: arm, link: link, run: run, bpm: bpm,
    onTempo: onTempo, playing: playing, realign: realign, frame: frame, transport: transport, beat: beat,
    clockmode: clockmode, clockss: clockss, unitWord: unitWord, barBeat: barBeat, S: S,
    _setSong: function (s) { song = s; } };
