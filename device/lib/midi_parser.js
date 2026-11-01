// Turns the raw byte stream from Max [midiin] (track MIDI from clips) into SYNTRX II helper commands.
// Only messages the SYNTRX II documents are forwarded. Program Change and Bank Select are dropped because the
// firmware turns them into a patch load; SysEx is dropped because the firmware re-dispatches the previous message
// when it sees F7 (see docs/SYNTRX_MIDI.md).

const DATA_LENGTH = { 0x80: 2, 0x90: 2, 0xA0: 2, 0xB0: 2, 0xC0: 1, 0xD0: 1, 0xE0: 2 };

class TrackMidiParser {
    /** @param {number[]} blockedCCs  controllers never forwarded */
    constructor(blockedCCs) {
        this.blockedCCs = new Set(blockedCCs);
        this.status = 0;
        this.data = [];
        this.inSysex = false;
        this.dropped = 0;
    }

    /**
     * Feeds one byte; returns a semantic message when one completes, else null.
     * Messages: {type:'note', note, velocity} | {type:'cc', controller, value} | {type:'bend', value}
     * The track's own channel is ignored: the device's channel setting is applied by the caller.
     */
    push(byte) {
        if (byte >= 0xF8) return null;                       // realtime from the track: clock is handled separately
        if (byte === 0xF0) { this.inSysex = true; this.status = 0; return null; }
        if (byte === 0xF7) { if (this.inSysex) this.dropped += 1; this.inSysex = false; return null; }
        if (this.inSysex) return null;
        if (byte >= 0xF1) { this.status = 0; this.data = []; this.dropped += 1; return null; }
        if (byte & 0x80) { this.status = byte; this.data = []; return null; }
        if (!this.status) return null;                       // data byte without status
        this.data.push(byte);
        const kind = this.status & 0xF0;
        if (this.data.length < DATA_LENGTH[kind]) return null;
        const [d1, d2] = this.data;
        this.data = [];                                      // running status: keep this.status
        return this.translate(kind, d1, d2);
    }

    translate(kind, d1, d2) {
        switch (kind) {
            case 0x90: return { type: 'note', note: d1, velocity: d2 };
            case 0x80: return { type: 'note', note: d1, velocity: 0 };
            case 0xB0:
                if (this.blockedCCs.has(d1)) { this.dropped += 1; return null; }
                return { type: 'cc', controller: d1, value: d2 };
            case 0xE0: return { type: 'bend', value: ((d2 << 7) | d1) - 8192 };
            default: this.dropped += 1; return null;         // program change, aftertouch: not forwarded
        }
    }
}

module.exports = { TrackMidiParser };
