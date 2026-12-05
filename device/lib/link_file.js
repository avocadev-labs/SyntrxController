// Writes the link state where the patch's overlay (syntrx_link.js) polls it, so the greyed panel does not depend on
// Node -> patch outlet messages. One file per device instance, keyed by the "---" token the overlay sends.
const fs = require('fs');
const path = require('path');

class LinkFile {
    /** @param {string} directory  must match LINK_DIR in device/syntrx_link.js */
    constructor(directory) {
        this.directory = directory;
        this.id = null;
    }

    /** @param {string} token  device-instance token from the overlay; anything but [A-Za-z0-9_-] is dropped */
    setId(token) {
        const id = String(token).replace(/[^A-Za-z0-9_-]/g, '');
        this.id = id || null;
    }

    /** Path of this instance's file, or null before the overlay sent its token. */
    get file() { return this.id ? path.join(this.directory, `link-${this.id}.json`) : null; }

    /**
     * Atomically replaces the file (write + rename) so the overlay never reads half a file.
     * @param {string} state  LinkMonitor state
     * @param {number} now  epoch ms
     */
    write(state, now) {
        if (!this.file) return;
        try {
            fs.mkdirSync(this.directory, { recursive: true });
            const temporary = `${this.file}.tmp`;
            fs.writeFileSync(temporary, JSON.stringify({ state, updated: now }));
            fs.renameSync(temporary, this.file);
        } catch (error) { /* the overlay falls back to port presence */ }
    }

    remove() {
        if (this.file) fs.rmSync(this.file, { force: true });
    }
}

module.exports = { LinkFile };
