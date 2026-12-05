// Tunable constants for the SYNTRX II Controller device (Node side). Defaults follow the SYNTRX II manual pp. 24-26.
const os = require('os');
const path = require('path');

module.exports = Object.freeze({
    HELPER: path.join(__dirname, '..', 'bin', 'syntrx-midi'),
    SUPPORT_DIR: path.join(os.homedir(), 'Library', 'Application Support', 'SYNTRX Controller'),
    DEFAULT_PORT_NAME: 'DOREMiDi',
    DEFAULT_CHANNEL: 1,
    DEFAULT_VELOCITY: 100,
    DEFAULT_CC_X: 70,           // manual p. 26: MIDI CC TO X, default CC 70
    DEFAULT_CC_Y: 71,           // manual p. 26: MIDI CC TO Y, default CC 71
    MOD_WHEEL_CC: 1,
    TEST_NOTE: 60,              // C3 in Ableton naming
    TEST_NOTE_MS: 1000,
    ECHO_TIMEOUT_MS: 300,       // no THRU echo after this = "no echo"
    RESTORE_WAIT_MS: 500,
    LINK_PROBE_MS: 2000,        // presence probe (Active Sensing via the helper) and link-file heartbeat
    LINK_ECHO_WINDOW_MS: 5000,  // no THRU echo for this long = SYNTRX not connected (two missed probes + slack)
    LINK_DIR: '/private/tmp/syntrx-controller',   // must match LINK_DIR in device/syntrx_link.js       // after 'dump', wait this long for a saved port before selecting the default
    HELPER_RESTART_LIMIT: 3,
    NODE_LOG_MAX_BYTES: 512 * 1024,
    // Bank Select MSB/LSB: the firmware turns CC 0/32 + Program Change into a patch load, so they are never forwarded.
    BLOCKED_CCS: Object.freeze([0, 32]),
    CLOCK_MODES: Object.freeze(['off', 'live', 'device']),
    TRANSPORT: Object.freeze({ start: 'FA', continue: 'FB', stop: 'FC' }),
});
