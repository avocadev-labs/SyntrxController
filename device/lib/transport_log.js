// Test-mode record of experimental Start/Continue/Stop commands and the user's hardware observations.
// Verdicts persist across sets in SUPPORT_DIR/transport-verdicts.json; every event is appended to transport-tests.jsonl.
const fs = require('fs');
const path = require('path');
const { TRANSPORT } = require('./config');

const VERDICTS = ['untested', 'responds', 'no response'];

class TransportLog {
    /** @param {string} directory  where the log and verdict files live */
    constructor(directory) {
        this.directory = directory;
        this.logFile = path.join(directory, 'transport-tests.jsonl');
        this.verdictFile = path.join(directory, 'transport-verdicts.json');
        this.verdicts = { start: 'untested', continue: 'untested', stop: 'untested' };
        this.lastCommand = null;
        this.load();
    }

    load() {
        try {
            const saved = JSON.parse(fs.readFileSync(this.verdictFile, 'utf8'));
            for (const key of Object.keys(this.verdicts)) {
                if (VERDICTS.includes(saved[key])) this.verdicts[key] = saved[key];
            }
        } catch (error) { /* no verdicts yet */ }
    }

    /**
     * Records a sent transport command.
     * @param {string} command  start | continue | stop
     * @param {object} details  bytes, send status, echo result, clock source note
     */
    sent(command, details) {
        this.lastCommand = command;
        this.append({ kind: 'sent', command, ...details });
    }

    /**
     * Stores what the user saw on the hardware for the last command sent.
     * @param {string} verdict  'responds' | 'no response'
     * @returns {string|null} the command the verdict applied to, or null if none was sent yet
     */
    observe(verdict) {
        if (!this.lastCommand || !VERDICTS.includes(verdict)) return null;
        this.verdicts[this.lastCommand] = verdict;
        this.append({ kind: 'verdict', command: this.lastCommand, verdict });
        this.write(this.verdictFile, JSON.stringify(this.verdicts, null, 2));
        return this.lastCommand;
    }

    /** One-line summary for the device, e.g. "FA untested · FB responds · FC no response". */
    summary() {
        return Object.keys(TRANSPORT).map((key) => `${TRANSPORT[key]} ${this.verdicts[key]}`).join(' · ');
    }

    append(entry) {
        this.write(this.logFile, JSON.stringify({ time: new Date().toISOString(), ...entry }) + '\n', true);
    }

    write(file, text, append = false) {
        try {
            fs.mkdirSync(this.directory, { recursive: true });
            if (append) fs.appendFileSync(file, text); else fs.writeFileSync(file, text);
        } catch (error) { /* logging must never break MIDI */ }
    }
}

module.exports = { TransportLog };
