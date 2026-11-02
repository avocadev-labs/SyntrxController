// SYNC section of the SYNTRX II Controller (Max "js", ES5): Live's tempo both ways, Start/Stop with Live's transport,
// RESYNC on the next bar. Everything goes to node as "transport <start|continue|stop>" (the helper owns the port).
// inlet 0: init | link <0|1> | run <0|1> | bpm <float> | realign | playing <0|1>
// outlet 0: node ("transport ...")   outlet 1: "set <bpm>" -> the BPM box   outlet 2: "set <text>" -> status line
//
// Transport is EXPERIMENTAL on the SYNTRX II (docs/SYNTRX_MIDI.md): Start/Stop act only with CLKS = MIDI, and Start
// sets the last step so the next clock plays step 1, which is what RESYNC relies on. SYNC RUN is off by default:
// Clock = Device with START/STOP, or Live's port Sync, already send Start/Stop, and both together would double them.
inlets = 1;
outlets = 3;

var ARM_MS = 800;               // nothing is sent until this long after load
var FRAME_MS = 20;              // bar-line check interval for RESYNC
var MIN_TEMPO = 20, MAX_TEMPO = 999;

var S = { armed: false, link: true, run: false, playing: false, realignAt: null };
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

function link(v) { S.link = !!v; status(S.link ? "SYNC BPM on: the BPM box sets Live's tempo" : "SYNC BPM off"); }
function run(v) { S.run = !!v; status(S.run ? "SYNC RUN on: Live's play/stop go to the SYNTRX" : "SYNC RUN off"); }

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
    if (!S.armed || !S.run) return;
    outlet(0, "transport", !on ? "stop" : songTime() < 1e-3 ? "start" : "continue");
}

/** RESYNC: Stop + Start on Live's next bar line while playing, Stop at once while stopped. */
function realign() {
    if (!S.armed) return;
    if (!S.playing) { outlet(0, "transport", "stop"); status("RESYNC: stopped"); return; }
    var barBeats = Number(song.get("signature_numerator")[0]) * 4 / Number(song.get("signature_denominator")[0]);
    S.realignAt = (Math.floor(songTime() / barBeats) + 1) * barBeats;
    status("RESYNC: restart on the next bar");
}

function frame() {
    if (S.realignAt === null || !song || songTime() < S.realignAt) return;
    outlet(0, "transport", "stop");
    outlet(0, "transport", "start");
    S.realignAt = null;
    status("RESYNC: restarted on the bar (experimental)");
}

function songTime() { return song ? Number(song.get("current_song_time")[0]) : 0; }
function status(text) { outlet(2, "set", text); }

if (typeof module !== "undefined") module.exports = { init: init, arm: arm, link: link, run: run, bpm: bpm,
    onTempo: onTempo, playing: playing, realign: realign, frame: frame, S: S, _setSong: function (s) { song = s; } };
