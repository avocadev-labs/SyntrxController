// SYNTRX II Controller — Node for Max entry point. Wires max-api to the device logic and the CoreMIDI helper.
const maxApi = require('max-api');
const config = require('./lib/config');
const { Device } = require('./lib/device');
const { HelperClient } = require('./lib/helper_client');
const { TransportLog } = require('./lib/transport_log');

const outlet = (...atoms) => maxApi.outlet(...atoms);
const helper = new HelperClient(config.HELPER, (event) => device.helperEvent(event), {
    restartLimit: config.HELPER_RESTART_LIMIT,
    log: (text) => maxApi.post(text),
});
const device = new Device({ outlet, helper, transportLog: new TransportLog(config.SUPPORT_DIR), config });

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
};
for (const [name, handler] of Object.entries(handlers)) maxApi.addHandler(name, handler);

process.on('exit', () => helper.stop());
maxApi.registerShutdownHook?.(() => helper.stop());
helper.start();
device.showClockMode();
