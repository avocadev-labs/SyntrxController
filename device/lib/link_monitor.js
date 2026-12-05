// Is the SYNTRX II reachable? Evidence, strongest first: the THRU echo of the helper's presence probe (or of any sent
// message) within the window; when the port has no echo input, port presence, vetoed by a MIDI Identity assignment of
// that cable to another instrument. An echo proves the loop through SYNTRX IN -> THRU is live, not that the synth
// processed anything (it has no MIDI out).

class LinkMonitor {
    /** @param {number} windowMs  no echo for this long = not connected */
    constructor(windowMs) {
        this.windowMs = windowMs;
        this.port = { uid: null, online: false, echoInput: false, assignedTo: null };
        this.onlineSince = null;
        this.lastEcho = null;
    }

    /**
     * Selected-port report from the helper.
     * @param {{uid?: number, online?: boolean, echoInput?: boolean, assignedTo?: string|null}} port
     * @param {number} now  epoch ms
     */
    setPort({ uid = null, online = false, echoInput = false, assignedTo = null }, now) {
        const changed = uid !== this.port.uid || Boolean(online) !== this.port.online;
        if (changed) {
            this.onlineSince = online ? now : null;
            this.lastEcho = null;
        }
        this.port = { uid, online: Boolean(online), echoInput: Boolean(echoInput), assignedTo: assignedTo || null };
    }

    /** @param {number} now  epoch ms of a THRU echo */
    echo(now) { this.lastEcho = now; }

    /**
     * @param {number} now  epoch ms
     * @returns {'connected'|'disconnected'|'checking'} checking = port just came up, first probe not back yet
     */
    state(now) {
        const { online, echoInput, assignedTo } = this.port;
        if (!online) return 'disconnected';
        if (!echoInput) return assignedTo && !/syntrx/i.test(assignedTo) ? 'disconnected' : 'connected';
        if (this.lastEcho !== null && now - this.lastEcho <= this.windowMs) return 'connected';
        return now - this.onlineSince < this.windowMs ? 'checking' : 'disconnected';
    }
}

module.exports = { LinkMonitor };
