// SYNTRX II Controller — Node for Max entry point. Wires max-api to the device logic and the CoreMIDI helper.
const maxApi = require('max-api');
const config = require('./lib/config');
const { Device } = require('./lib/device');
const { HelperClient } = require('./lib/helper_client');
const { TransportLog } = require('./lib/transport_log');
const { NodeLog } = require('./lib/node_log');
const { LinkFile } = require('./lib/link_file');

const nodeLog = new NodeLog(config.SUPPORT_DIR, config.NODE_LOG_MAX_BYTES);
// A rejected outlet() would reach Node for Max's unhandledRejection handler, which shuts the script down: catch it.
const outlet = (...atoms) => {
    nodeLog.write('OUT', atoms);
    maxApi.outlet(...atoms).catch((error) => nodeLog.write('ERR', `outlet ${atoms[0]}: ${error.message}`));
};
const helper = new HelperClient(config.HELPER, (event) => {
    if (event.ev !== 'clock' && !event.probe) nodeLog.write('EV', event);
    device.helperEvent(event);
}, {
    restartLimit: config.HELPER_RESTART_LIMIT,
    log: (text) => { nodeLog.write('ERR', text); maxApi.post(text); },
});
const device = new Device({ outlet, helper, transportLog: new TransportLog(config.SUPPORT_DIR), config });
const linkFile = new LinkFile(config.LINK_DIR);

const handlers = {
    refresh: () => device.refresh(),
    port: (index) => device.choosePort(index),
    restoreport: (...atoms) => device.restorePort(...atoms),
    channel: (v) => device.setChannel(v),
    velocity: (v) => device.setVelocity(v),
    ccx: (v) => device.setCC('x', v),
    ccy: (v) => device.setCC('y', v),
    joyx: (v) => device.joystick('x', v),
    joyy: (v) => device.joystick('y', v),
    mod: (v) => device.modWheel(v),
    bend: (v) => device.bend(v),
    kbd: (note, velocity) => device.keyboard(note, velocity),
    testnote: () => device.testNote(),
    notesoff: () => device.notesOff(),
    transport: (command) => device.transport(command),
    testmode: (on) => device.setTestMode(on),
    verdict: (...words) => device.verdict(words.join(' ')),
    clockmode: (index) => device.setClockMode(index),
    clocktransport: (on) => device.setClockTransport(on),
    trackmidi: (on) => device.setTrackMidi(on),
    playing: (on) => device.playing(on),
    tempo: (bpm) => device.tempo(bpm),
    beat: () => device.beat(),
    midi: (byte) => device.trackByte(byte),
    linkid: (token) => linkFile.setId(token),
};
for (const [name, handler] of Object.entries(handlers)) {
    maxApi.addHandler(name, (...args) => {
        if (name !== 'midi' && name !== 'beat' && name !== 'linkid') nodeLog.write('IN', name, args);
        handler(...args);
    });
}

const linkTimer = setInterval(() => linkFile.write(device.linkTick(), Date.now()), config.LINK_PROBE_MS);
process.on('exit', () => { clearInterval(linkTimer); linkFile.remove(); helper.stop(); });
maxApi.registerShutdownHook?.(() => helper.stop());
helper.start();
device.showClockMode();
