// Diagnostic log for the Node side: what Max sent, what the helper said, and every outlet call with its result.
// Max's console is not reachable from outside Live, so this file is how device problems get diagnosed.
const fs = require('fs');
const path = require('path');

class NodeLog {
    /**
     * @param {string} directory  folder for node.log
     * @param {number} maxBytes  the log restarts when it grows past this
     */
    constructor(directory, maxBytes) {
        this.file = path.join(directory, 'node.log');
        this.maxBytes = maxBytes;
        try {
            fs.mkdirSync(directory, { recursive: true });
            fs.writeFileSync(this.file, `${new Date().toISOString()} start pid ${process.pid}\n`);
        } catch (error) { /* logging must never break MIDI */ }
    }

    /** Appends one line: kind (IN / EV / OUT / ERR) and details. */
    write(kind, ...details) {
        try {
            if (fs.statSync(this.file).size > this.maxBytes) fs.writeFileSync(this.file, '');
            const text = details.map((d) => (typeof d === 'string' ? d : JSON.stringify(d))).join(' ');
            fs.appendFileSync(this.file, `${new Date().toISOString()} ${kind} ${text}\n`);
        } catch (error) { /* logging must never break MIDI */ }
    }
}

module.exports = { NodeLog };
