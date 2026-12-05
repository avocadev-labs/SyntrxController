import Foundation

// Unit tests for the helper's pure logic. Built by scripts/test.sh together with helper/Sources (minus main.swift).

var failures = 0
var passes = 0
func check(_ condition: @autoclosure () -> Bool, _ label: String) {
    if condition() { passes += 1 } else { failures += 1; print("FAIL: \(label)") }
}
func parse(_ json: String) -> Result<Action, Error> {
    Result { try Action.parse(try JSONDecoder().decode(Command.self, from: Data(json.utf8))) }
}

// MARK: MidiMessage encoding
check(MidiMessage.noteOn(channel: 1, note: 60, velocity: 100).bytes == [0x90, 60, 100], "note on ch1 C3")
check(MidiMessage.noteOff(channel: 16, note: 60).bytes == [0x8F, 60, 0], "note off ch16")
check(MidiMessage.controlChange(channel: 1, controller: 70, value: 127).bytes == [0xB0, 70, 127], "CC70 joystick X")
check(MidiMessage.controlChange(channel: 2, controller: 1, value: 64).bytes == [0xB1, 1, 64], "CC1 mod wheel ch2")
check(MidiMessage.pitchBend(channel: 1, value: 0).bytes == [0xE0, 0x00, 0x40], "bend centre = 0x2000")
check(MidiMessage.pitchBend(channel: 1, value: -8192).bytes == [0xE0, 0x00, 0x00], "bend min")
check(MidiMessage.pitchBend(channel: 1, value: 8191).bytes == [0xE0, 0x7F, 0x7F], "bend max")
check(MidiMessage.realtime(.start).bytes == [0xFA], "start FA")
check(MidiMessage.realtime(.continue).bytes == [0xFB], "continue FB")
check(MidiMessage.realtime(.stop).bytes == [0xFC], "stop FC")
check(MidiMessage.realtime(.clock).bytes == [0xF8], "clock F8")

// MARK: validation
check((try? MidiMessage.noteOn(channel: 0, note: 60, velocity: 1).validated()) == nil, "channel 0 rejected")
check((try? MidiMessage.noteOn(channel: 17, note: 60, velocity: 1).validated()) == nil, "channel 17 rejected")
check((try? MidiMessage.noteOn(channel: 1, note: 128, velocity: 1).validated()) == nil, "note 128 rejected")
check((try? MidiMessage.controlChange(channel: 1, controller: 70, value: 128).validated()) == nil, "CC value 128 rejected")
check((try? MidiMessage.pitchBend(channel: 1, value: 8192).validated()) == nil, "bend 8192 rejected")
check((try? MidiMessage.pitchBend(channel: 1, value: -8192).validated()) != nil, "bend -8192 accepted")

// MARK: describe / note names
check(MidiMessage.noteName(60) == "C3", "60 = C3 (Ableton naming)")
check(MidiMessage.noteName(0) == "C-2", "0 = C-2")
check(MidiMessage.describe([0x90, 60, 100]) == "Note On C3 vel 100 ch1 [90 3C 64]", "describe note on")
check(MidiMessage.describe([0x90, 60, 0]).hasPrefix("Note Off"), "note on vel 0 described as off")
check(MidiMessage.describe([0xFA]) == "Start (realtime) [FA]", "describe start")
check(MidiMessage.describe([0xE0, 0, 0x40]) == "Pitch Bend 0 ch1 [E0 00 40]", "describe bend")

// MARK: UMP decoding
check(UMPDecoder.bytes(fromWord: 0x2090_3C64) == [0x90, 0x3C, 0x64], "UMP note on")
check(UMPDecoder.bytes(fromWord: 0x10F8_0000) == [0xF8], "UMP clock")
check(UMPDecoder.bytes(fromWord: 0x20C0_0500) == [0xC0, 0x05], "UMP program change is 2 bytes")
check(UMPDecoder.bytes(fromWord: 0x3004_7E7F) == nil, "UMP sysex ignored")

// MARK: command parsing (boundary validation)
check((try? parse(#"{"cmd":"note","channel":1,"note":60,"velocity":100}"#).get()) == .send(.noteOn(channel: 1, note: 60, velocity: 100)), "parse note")
check((try? parse(#"{"cmd":"note","channel":1,"note":60,"velocity":0}"#).get()) == .send(.noteOff(channel: 1, note: 60)), "velocity 0 = note off")
check((try? parse(#"{"cmd":"realtime","type":"continue"}"#).get()) == .send(.realtime(.continue)), "parse continue")
check((try? parse(#"{"cmd":"realtime","type":"clock"}"#).get()) == nil, "raw clock not accepted from bridge")
check((try? parse(#"{"cmd":"realtime","type":"activeSensing"}"#).get()) == nil, "probe byte not accepted as a realtime command")
check((try? parse(#"{"cmd":"probe"}"#).get()) == .probe, "parse probe")
check(Config.probe.status == 0xFE, "probe is Active Sensing, never SysEx or a CC")

// MARK: MIDI Identity assignments (Avocado MIDI Hub)
let identityJSON = #"[{"virtualUniqueID":-2088357340,"interfaceKey":1232591102,"choice":{"custom":{"_0":"D-THING"}},"interfaceName":"DOREMiDi"},{"virtualUniqueID":-1021761674,"interfaceKey":555,"choice":{"instrument":{"_0":"syntrx"}},"interfaceName":"X"}]"#
let identities = IdentityAssignments.parse(Data(identityJSON.utf8))
check(identities.map(\.instrument) == ["D-THING", "syntrx"], "custom and instrument choices decoded")
check(IdentityAssignments.covering(-1021761674, in: identities)?.interfaceUID == 555, "virtual port maps to its physical interface")
check(IdentityAssignments.covering(1232591102, in: identities)?.instrument == "D-THING", "physical interface maps to its assignment")
check(IdentityAssignments.covering(7, in: identities) == nil, "unassigned port has none")
check(IdentityAssignments.parse(Data("not json".utf8)).isEmpty, "unreadable prefs = no assignments")
check((try? parse(#"{"cmd":"sysex","bytes":[240,247]}"#).get()) == nil, "no sysex command exists")
check((try? parse(#"{"cmd":"program","value":1}"#).get()) == nil, "no program change command exists")
check((try? parse(#"{"cmd":"cc","channel":1,"controller":70}"#).get()) == nil, "missing value rejected")
check((try? parse(#"{"cmd":"beat","bpm":5}"#).get()) == nil, "bpm out of range rejected")
check((try? parse(#"{"cmd":"beat","bpm":120,"start":true}"#).get()) == .beat(bpm: 120, sendStart: true), "parse beat")

// MARK: EchoMatcher
var echoes = EchoMatcher(windowNs: 100)
echoes.sent([0x90, 60, 100], at: 1_000)
check(echoes.received([0x90, 60, 99], at: 1_010) == nil, "different bytes are not an echo")
check(echoes.received([0x90, 60, 100], at: 1_050) != nil, "echo inside window matches")
check(echoes.received([0x90, 60, 100], at: 1_060) == nil, "an echo matches only once")
echoes.sent([0xFA], at: 2_000)
check(echoes.received([0xFA], at: 2_500) == nil, "late echo outside window ignored")
echoes.sent([0xF8], at: 3_000)
check(echoes.pendingCount == 0, "clock pulses are not tracked as echoes")

// MARK: ClockWatch
var watch = ClockWatch(windowNs: 1_000, margin: 2)
for t in stride(from: UInt64(0), to: 500, by: 50) { watch.sentPulse(at: t); watch.receivedPulse(at: t + 5) }
check(!watch.foreignClock(at: 600), "our own echoed clock is not foreign")
for t in stride(from: UInt64(600), to: 700, by: 20) { watch.receivedPulse(at: t) }
check(watch.foreignClock(at: 700), "extra pulses reveal a second clock stream")
var idle = ClockWatch(windowNs: 1_000, margin: 2)
for t in stride(from: UInt64(0), to: 200, by: 20) { idle.receivedPulse(at: t) }
check(idle.foreignClock(at: 200), "clock arriving while we send none is foreign")

// MARK: ClockPlanner (flywheel)
var planner = ClockPlanner(ticksPerBeat: 24, correction: 0.125, maxStepNs: 500_000)
let first = planner.start(at: 1_000_000_000, bpm: 120)
check(first.count == 24 && first.first == 1_000_000_000, "start plans 24 pulses from the beat")
check(first[1] - first[0] == 20_833_333, "120 bpm spacing = 20.833 ms")
let second = planner.extend()
check(second.first == 1_500_000_000, "flywheel plans the next beat one beat later")
check(planner.sync(at: 1_500_000_000, bpm: 120) == .shift(0), "on-time beat needs no correction")
check(planner.sync(at: 1_502_000_000, bpm: 120) == .shift(250_000), "2 ms late beat corrected by 1/8")
check(planner.sync(at: 1_530_000_000, bpm: 120) == .shift(500_000), "30 ms late beat: correction clamped to 0.5 ms")
check(planner.nextBeatStart == 2_000_750_000, "corrections move the flywheel")
check(planner.sync(at: 1_800_000_000, bpm: 120) == .resync(1_800_000_000), "jump beyond a quarter beat resyncs")
_ = planner.start(at: 5_000_000_000, bpm: 120)
check(planner.sync(at: 5_000_000_000, bpm: 150) == .shift(0) && planner.extend()[1] - 5_500_000_000 == 16_666_667, "tempo change applies to the next planned beat")

// MARK: ClockOwnerLock
let lockDir = FileManager.default.temporaryDirectory.appendingPathComponent("syntrx-lock-test-\(getpid())")
let ownerA = ClockOwnerLock(portID: 42, directory: lockDir)
let ownerB = ClockOwnerLock(portID: 42, directory: lockDir)
let otherPort = ClockOwnerLock(portID: 43, directory: lockDir)
check(ownerA.acquire(), "first owner gets the clock lock")
check(!ownerB.acquire(), "second owner on the same port is refused")
check(otherPort.acquire(), "a different port has its own lock")
ownerA.release()
check(ownerB.acquire(), "lock is free after release")
ownerB.release(); otherPort.release()
try? FileManager.default.removeItem(at: lockDir)

print("helper unit tests: \(passes) passed, \(failures) failed")
exit(failures == 0 ? 0 : 1)
