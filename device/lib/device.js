// SYNTRX II Controller device logic: maps Max UI/track input to helper commands and helper events to UI text.
// Status wording is deliberate: a port being present is "MIDI Port Connected", never "SYNTRX Online" — the
// SYNTRX II has no MIDI out, so the synth itself can never confirm anything.
const { TrackMidiParser } = require('./midi_parser');
const { LinkMonitor } = require('./link_monitor');

class Device {
    /**
     * @param {object} deps
     * @param {(...atoms) => void} deps.outlet  sends a message to the patcher (first atom = route key)
     * @param {{send: (cmd: object) => boolean}} deps.helper  helper client
     * @param {import('./transport_log').TransportLog} deps.transportLog
     * @param {object} deps.config  ./config
     * @param {{setTimeout: Function, clearTimeout: Function, now: () => number}} [deps.clock]
     */
    constructor({ outlet, helper, transportLog, config, clock }) {
        this.outlet = outlet;
        this.helper = helper;
        this.transportLog = transportLog;
        this.config = config;
        this.clock = clock ?? { setTimeout, clearTimeout, now: () => Date.now() };
        this.parser = new TrackMidiParser(config.BLOCKED_CCS);
        this.state = {
            ports: [], selected: null, wantedName: null, wantedUid: null,
            channel: config.DEFAULT_CHANNEL, velocity: config.DEFAULT_VELOCITY,
            ccX: config.DEFAULT_CC_X, ccY: config.DEFAULT_CC_Y,
            sentValues: {}, testMode: false, clockMode: 'off', clockTransport: true,
            playing: false, tempo: 120, clockStarted: false, trackMidi: true, foreignClock: false, link: null,
        };
        this.link = new LinkMonitor(config.LINK_ECHO_WINDOW_MS);
        this.trackHeld = new Set();    // notes the track holds on the synth right now
        this.echoTimer = null;
        this.testNoteTimer = null;
    }

    // ---------- inputs from Max ----------

    /**
     * Helper is ready: list ports and ask the patcher to re-send stored settings ("dump" — Node starts after the
     * parameters were restored, so their load-time output was lost). The saved port arrives via restorePort; if
     * none does, the default cable is selected.
     */
    ready() {
        this.helper.send({ cmd: 'list' });
        // A helper restarted after a crash starts with no port: the choice made before still stands.
        if (this.state.wantedName) this.selectWanted();
        this.outlet('dump');
        this.clock.setTimeout(() => {
            if (this.state.wantedName) return;
            this.state.wantedName = this.config.DEFAULT_PORT_NAME;
            this.helper.send({ cmd: 'select', name: this.config.DEFAULT_PORT_NAME });
        }, this.config.RESTORE_WAIT_MS);
    }

    refresh() { this.helper.send({ cmd: 'list' }); }

    /** umenu index chosen by the user. */
    choosePort(index) {
        const port = this.state.ports[index];
        if (!port) return;
        this.state.wantedName = port.name;
        this.state.wantedUid = port.uid;
        this.helper.send({ cmd: 'select', uid: port.uid, name: port.name });
        this.outlet('portsave', port.name, port.uid);
    }

    /** Saved port from the Live set (pattr): name words..., uid last. */
    restorePort(...atoms) {
        if (atoms.length < 2) return;
        const uid = Number(atoms[atoms.length - 1]);
        const name = atoms.slice(0, -1).join(' ');
        if (name === this.state.wantedName && uid === this.state.wantedUid) return;
        this.state.wantedName = name;
        this.state.wantedUid = Number.isFinite(uid) ? uid : null;
        this.selectWanted();
    }

    selectWanted() {
        const { wantedName: name, wantedUid: uid } = this.state;
        this.helper.send({ cmd: 'select', name, ...(uid ? { uid } : {}) });
    }

    setChannel(value) {
        const channel = this.clampInt(value, 1, 16);
        if (channel === this.state.channel) return;
        this.helper.send({ cmd: 'allNotesOff' });           // notes held on the old channel would hang
        this.trackHeld.clear();
        this.state.channel = channel;
        this.state.sentValues = {};
        this.diag('ch', `${channel}  (SYNTRX M-CH must be ${channel} or 0 = OMNI)`);
    }

    setVelocity(value) { this.state.velocity = this.clampInt(value, 1, 127); }

    /** Configurable joystick CC numbers; must match the synth's CC X / CC Y settings (manual p. 26). */
    setCC(axis, value) {
        const key = axis === 'x' ? 'ccX' : 'ccY';
        this.state[key] = this.clampInt(value, 0, 127);
        this.state.sentValues = {};
    }

    joystick(axis, value) { this.cc(axis === 'x' ? this.state.ccX : this.state.ccY, value); }

    modWheel(value) { this.cc(this.config.MOD_WHEEL_CC, value); }

    bend(value) {
        const bend = this.clampInt(value, -8192, 8191);
        if (this.state.sentValues.bend === bend) return;
        this.state.sentValues.bend = bend;
        this.helper.send({ cmd: 'bend', channel: this.state.channel, value: bend });
    }

    /** Virtual keyboard: velocity from kslider is replaced by the Velocity parameter; 0 = release. */
    keyboard(note, velocity) {
        this.note(this.clampInt(note, 0, 127), Number(velocity) > 0 ? this.state.velocity : 0);
    }

    testNote() {
        const note = this.config.TEST_NOTE;
        this.clock.clearTimeout(this.testNoteTimer);
        this.note(note, this.state.velocity);
        this.testNoteTimer = this.clock.setTimeout(() => this.note(note, 0), this.config.TEST_NOTE_MS);
    }

    notesOff() { this.trackHeld.clear(); this.helper.send({ cmd: 'allNotesOff' }); }

    /** START / CONTINUE / STOP buttons. Experimental: the manual does not document them. */
    transport(command) {
        if (!this.config.TRANSPORT[command]) return;
        this.helper.send({ cmd: 'realtime', type: command });
        if (this.state.testMode) {
            this.pendingTransport = command;
            this.log(`TEST ${this.config.TRANSPORT[command]} ${command.toUpperCase()} sent — watch the SYNTRX sequencer, then press RESPONDED or NO RESPONSE`);
        }
    }

    setTestMode(on) {
        this.state.testMode = Boolean(Number(on));
        this.log(this.state.testMode ? 'Test mode ON: every transport command is logged for hardware verification' : 'Test mode OFF');
        this.outlet('verdicts', this.transportLog.summary());
    }

    /** User's observation of the hardware after the last transport command. */
    verdict(text) {
        const command = this.transportLog.observe(text);
        if (!command) return this.log('No transport command sent yet in test mode');
        this.log(`Recorded: ${this.config.TRANSPORT[command]} ${command.toUpperCase()} → ${text}`);
        this.outlet('verdicts', this.transportLog.summary());
    }

    /** 0 = off, 1 = Live's own MIDI Sync output (Preferences), 2 = this device generates clock. */
    setClockMode(index) {
        const mode = this.config.CLOCK_MODES[this.clampInt(index, 0, 2)];
        if (mode === this.state.clockMode) return;
        if (this.state.clockMode === 'device') this.stopDeviceClock();
        this.state.clockMode = mode;
        this.showClockMode();
    }

    setClockTransport(on) { this.state.clockTransport = Boolean(Number(on)); }

    /** Switched off mid-note, the track's note-off would never be forwarded: release what it holds now. */
    setTrackMidi(on) {
        this.state.trackMidi = Boolean(Number(on));
        if (this.state.trackMidi) return;
        this.trackHeld.forEach((note) => this.note(note, 0));
        this.trackHeld.clear();
        this.parser = new TrackMidiParser(this.config.BLOCKED_CCS);   // a half-read message must not complete later
    }

    playing(on) {
        this.state.playing = Boolean(Number(on));
        if (!this.state.playing && this.state.clockMode === 'device') this.stopDeviceClock();
    }

    tempo(bpm) { if (Number(bpm) > 0) this.state.tempo = Number(bpm); }

    /** Quarter-note tick from the patcher's transport-synced metro. */
    beat() {
        if (this.state.clockMode !== 'device' || !this.state.playing) return;
        const start = !this.state.clockStarted && this.state.clockTransport;
        this.state.clockStarted = true;
        this.helper.send({ cmd: 'beat', bpm: this.state.tempo, start });
    }

    /** One raw byte of track MIDI from [midiin]. */
    trackByte(byte) {
        if (!this.state.trackMidi) return;
        const message = this.parser.push(Number(byte));
        if (!message) return;
        if (message.type === 'note') {
            if (message.velocity > 0) this.trackHeld.add(message.note); else this.trackHeld.delete(message.note);
            this.note(message.note, message.velocity);
        }
        else if (message.type === 'cc') this.helper.send({ cmd: 'cc', channel: this.state.channel, controller: message.controller, value: message.value });
        else if (message.type === 'bend') this.helper.send({ cmd: 'bend', channel: this.state.channel, value: message.value });
    }

    /**
     * Every LINK_PROBE_MS: reports the link state (outlet only on change), then probes for the next tick.
     * @returns {string} the LinkMonitor state, for the link file
     */
    linkTick() {
        const state = this.link.state(this.clock.now());
        if (state !== this.state.link) {
            this.state.link = state;
            this.outlet('link', state);
        }
        if (this.state.selected) this.helper.send({ cmd: 'probe' });
        return state;
    }

    // ---------- events from the helper ----------

    helperEvent(event) {
        switch (event.ev) {
            case 'ready': return this.ready();
            case 'ports': return this.showPorts(event);
            case 'selected': return this.showSelected(event);
            case 'sent': return this.showSent(event);
            case 'echo': return this.showEcho(event);
            case 'clock': return this.showClock(event);
            case 'foreign': return this.diag('hw', `Foreign message on the THRU input: ${event.text}`);
            case 'error': return this.log(`Helper: ${event.msg}`);
            case 'exit':
                this.link.setPort({ online: false }, this.clock.now());
                return this.status('MIDI helper stopped — restarting');
            default: return undefined;
        }
    }

    showPorts({ destinations, selected }) {
        this.state.ports = destinations;
        this.outlet('portmenu', 'clear');
        destinations.forEach((port) => this.outlet('portmenu', 'append', port.name));
        const index = selected ? destinations.findIndex((port) => port.uid === selected.uid) : -1;
        if (index >= 0) this.outlet('portmenu', 'set', index);
    }

    showSelected({ name, uid, online, echoInput, assignedTo }) {
        this.state.selected = online ? { name, uid } : null;
        this.link.setPort({ uid, online, echoInput, assignedTo }, this.clock.now());
        if (!name) return this.status('No MIDI port selected');
        this.status(online ? 'MIDI Port Connected' : 'MIDI Port Offline');
        this.diag('out', online ? name : `${name} (offline)`);
        this.diag('hw', echoInput ? 'Not verified yet — THRU input found, waiting for an echo' : 'Not verifiable — SYNTRX II has no MIDI out');
        const index = this.state.ports.findIndex((port) => port.uid === uid);
        if (online && index >= 0) this.outlet('portmenu', 'set', index);
    }

    showSent({ text, status, time, note }) {
        this.diag('msg', text);
        this.diag('time', new Date(time).toISOString().slice(11, 23));
        this.diag('send', status === 0 ? 'Transmitted (CoreMIDI noErr) — not proof of receipt' : `FAILED ${note || `OSStatus ${status}`}`);
        if (status !== 0) return;
        this.clock.clearTimeout(this.echoTimer);
        this.awaitingEcho = text;
        this.echoTimer = this.clock.setTimeout(() => {
            this.awaitingEcho = null;
            this.diag('hw', 'No THRU echo — synth receipt not verifiable');
            this.recordTransport(text, false, null);
        }, this.config.ECHO_TIMEOUT_MS);
    }

    showEcho({ text, ms }) {
        this.link.echo(this.clock.now());
        if (text !== this.awaitingEcho) return;
        this.clock.clearTimeout(this.echoTimer);
        this.awaitingEcho = null;
        this.diag('hw', `THRU echo ${Number(ms).toFixed(1)} ms: reached the SYNTRX MIDI IN loop (not a synth reply)`);
        this.recordTransport(text, true, ms);
    }

    showClock({ state, foreign, receivedPerSecond }) {
        this.state.foreignClock = Boolean(foreign);
        if (state.startsWith('stopped') || state.startsWith('blocked')) this.state.clockStarted = false;
        const extra = foreign ? ` · external clock seen (${receivedPerSecond}/s)` : '';
        this.outlet('clock', `${this.clockModeLabel()} · ${state}${extra}`);
    }

    // ---------- internals ----------

    note(note, velocity) {
        this.helper.send({ cmd: 'note', channel: this.state.channel, note, velocity });
    }

    cc(controller, value) {
        const v = this.clampInt(value, 0, 127);
        if (this.state.sentValues[`cc${controller}`] === v) return;
        this.state.sentValues[`cc${controller}`] = v;
        this.helper.send({ cmd: 'cc', channel: this.state.channel, controller, value: v });
    }

    stopDeviceClock() {
        this.helper.send({ cmd: 'clockStop', stop: this.state.clockTransport && this.state.clockStarted });
        this.state.clockStarted = false;
    }

    showClockMode() {
        const hints = {
            off: 'Clock: OFF — no clock sent by this device',
            live: "Clock: Live's MIDI Sync (Preferences › Link/Tempo/MIDI › Output › Sync ON for this port); device sends none",
            device: 'Clock: DEVICE — 24 ppqn from Live tempo while Live plays (one owner per port)',
        };
        this.outlet('clock', hints[this.state.clockMode]);
    }

    clockModeLabel() { return { off: 'OFF', live: 'LIVE SYNC', device: 'DEVICE' }[this.state.clockMode]; }

    recordTransport(text, echo, ms) {
        if (!this.state.testMode || !this.pendingTransport) return;
        const command = this.pendingTransport;
        this.pendingTransport = null;
        this.transportLog.sent(command, { message: text, echo, echoMs: ms, clockMode: this.state.clockMode });
    }

    status(text) { this.outlet('status', text); }
    diag(field, text) { this.outlet('diag', field, text); }
    log(text) { this.outlet('log', text); }

    clampInt(value, low, high) {
        const n = Math.round(Number(value));
        return Number.isFinite(n) ? Math.max(low, Math.min(high, n)) : low;
    }
}

module.exports = { Device };
