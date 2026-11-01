// Spawns the syntrx-midi helper and speaks its JSON-lines protocol.
const { spawn } = require('child_process');
const readline = require('readline');

class HelperClient {
    /**
     * @param {string} binary  path to syntrx-midi
     * @param {(event: object) => void} onEvent  called for every event line from the helper
     * @param {{restartLimit?: number, log?: (text: string) => void}} options
     */
    constructor(binary, onEvent, options = {}) {
        this.binary = binary;
        this.onEvent = onEvent;
        this.restartLimit = options.restartLimit ?? 3;
        this.log = options.log ?? (() => {});
        this.restarts = 0;
        this.child = null;
        this.stopping = false;
    }

    /** Starts the helper process (no-op if it is running). */
    start() {
        if (this.child) return;
        this.stopping = false;
        const child = spawn(this.binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
        this.child = child;
        readline.createInterface({ input: child.stdout }).on('line', (line) => this.handleLine(line));
        child.stderr.on('data', (data) => this.log(`helper stderr: ${String(data).trim()}`));
        child.on('error', (error) => this.onEvent({ ev: 'error', msg: `helper failed to start: ${error.message}` }));
        child.on('exit', (code) => this.handleExit(child, code));
    }

    /**
     * Sends one command object to the helper.
     * @param {object} command  e.g. {cmd: 'note', channel: 1, note: 60, velocity: 100}
     * @returns {boolean} false when the helper is not running
     */
    send(command) {
        if (!this.child || !this.child.stdin.writable) return false;
        this.child.stdin.write(JSON.stringify(command) + '\n');
        return true;
    }

    /** Asks the helper to release notes and exit. */
    stop() {
        this.stopping = true;
        if (!this.child) return;
        this.send({ cmd: 'quit' });
        this.child.stdin.end();
    }

    handleLine(line) {
        try {
            this.onEvent(JSON.parse(line));
        } catch (error) {
            this.log(`unparseable helper line: ${line}`);
        }
    }

    handleExit(child, code) {
        if (this.child !== child) return;
        this.child = null;
        if (this.stopping) return;
        this.onEvent({ ev: 'exit', code });
        if (this.restarts < this.restartLimit) {
            this.restarts += 1;
            this.start();
        }
    }
}

module.exports = { HelperClient };
