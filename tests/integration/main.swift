import CoreMIDI
import Foundation

// End-to-end port routing test for device/bin/syntrx-midi without hardware.
// Creates a virtual destination + same-named virtual source that echoes everything back (a fake MIDI THRU loop),
// plus a second "bystander" destination that must never receive anything. Drives the helper over stdin.
// usage: VirtualPortTest <path to syntrx-midi>

var failures = 0, passes = 0
func check(_ ok: Bool, _ label: String) { if ok { passes += 1 } else { failures += 1; print("FAIL: \(label)") } }

let tag = "SyntrxTest-\(getpid())"
let portName = "\(tag) Port", bystanderName = "\(tag) Bystander"
let lock = NSLock()
var received: [(bytes: [UInt8], time: UInt64)] = []
var bystanderHits = 0
var echoEnabled = true

var tb = mach_timebase_info_data_t(); mach_timebase_info(&tb)
var client = MIDIClientRef()
MIDIClientCreateWithBlock(tag as CFString, &client, nil)
var thruSource = MIDIEndpointRef()
MIDISourceCreateWithProtocol(client, portName as CFString, ._1_0, &thruSource)

func words(_ list: UnsafePointer<MIDIEventList>) -> [UInt32] {
    var out: [UInt32] = []
    for packet in list.unsafeSequence() {
        withUnsafeBytes(of: packet.pointee.words) { raw in
            let w = raw.bindMemory(to: UInt32.self)
            for i in 0..<Int(packet.pointee.wordCount) { out.append(w[i]) }
        }
    }
    return out
}

var destination = MIDIEndpointRef()
MIDIDestinationCreateWithProtocol(client, portName as CFString, ._1_0, &destination) { list, _ in
    lock.lock()
    for packet in list.unsafeSequence() {
        // CoreMIDI delivery timestamp (host time) converted to ns; 0 means "now".
        let stamp = packet.pointee.timeStamp
        let time = stamp == 0 ? DispatchTime.now().uptimeNanoseconds : stamp * UInt64(tb.numer) / UInt64(tb.denom)
        var one = MIDIEventList(protocol: ._1_0, numPackets: 1, packet: packet.pointee)
        for word in words(&one) { if let b = UMPDecoder.bytes(fromWord: word) { received.append((b, time)) } }
    }
    let echo = echoEnabled
    lock.unlock()
    if echo { MIDIReceivedEventList(thruSource, list) }
}
var bystander = MIDIEndpointRef()
MIDIDestinationCreateWithProtocol(client, bystanderName as CFString, ._1_0, &bystander) { _, _ in
    lock.lock(); bystanderHits += 1; lock.unlock()
}
var uid: Int32 = 0
MIDIObjectGetIntegerProperty(destination, kMIDIPropertyUniqueID, &uid)
Thread.sleep(forTimeInterval: 0.5)

// Spawn the helper.
let helper = Process()
helper.executableURL = URL(fileURLWithPath: CommandLine.arguments[1])
let lockDirectory = FileManager.default.temporaryDirectory.appendingPathComponent("syntrx-it-\(getpid())")
helper.environment = ["SYNTRX_SUPPORT_DIR": lockDirectory.path, "SYNTRX_IDENTITY_DOMAIN": "\(tag).identity"]
let stdinPipe = Pipe(), stdoutPipe = Pipe()
helper.standardInput = stdinPipe
helper.standardOutput = stdoutPipe
var events: [[String: Any]] = []
stdoutPipe.fileHandleForReading.readabilityHandler = { handle in
    let text = String(decoding: handle.availableData, as: UTF8.self)
    lock.lock()
    for line in text.split(separator: "\n") {
        if let obj = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] { events.append(obj) }
    }
    lock.unlock()
}
try! helper.run()
func send(_ json: String) { stdinPipe.fileHandleForWriting.write(Data((json + "\n").utf8)) }
func wait(_ seconds: Double) { Thread.sleep(forTimeInterval: seconds) }
func eventsNamed(_ name: String) -> [[String: Any]] { lock.lock(); defer { lock.unlock() }; return events.filter { $0["ev"] as? String == name } }
func resetCapture() { lock.lock(); received.removeAll(); events.removeAll(); lock.unlock() }
func capturedBytes() -> [[UInt8]] { lock.lock(); defer { lock.unlock() }; return received.map(\.bytes) }

wait(0.5)
check(!eventsNamed("ready").isEmpty, "helper reports ready")

// 1. Port list contains the test port; selection by name binds it and finds the echo input.
send(#"{"cmd":"list"}"#); wait(0.3)
let names = (eventsNamed("ports").last?["destinations"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }
check(names.contains(portName), "port list contains the virtual destination")
send(#"{"cmd":"select","name":"\#(portName)"}"#); wait(0.3)
let sel = eventsNamed("selected").last
check(sel?["online"] as? Bool == true, "selected port is online")
check(sel?["echoInput"] as? Bool == true, "same-named source found as echo input")
check((sel?["uid"] as? Int).map(Int32.init) == uid, "selected uid matches")

// 2. Documented messages arrive byte-exact, and only on the selected port.
resetCapture()
let commands = [
    #"{"cmd":"note","channel":1,"note":60,"velocity":100}"#, #"{"cmd":"note","channel":1,"note":60,"velocity":0}"#,
    #"{"cmd":"cc","channel":1,"controller":1,"value":64}"#, #"{"cmd":"cc","channel":1,"controller":70,"value":127}"#,
    #"{"cmd":"cc","channel":1,"controller":71,"value":0}"#, #"{"cmd":"bend","channel":1,"value":-8192}"#,
    #"{"cmd":"bend","channel":1,"value":0}"#, #"{"cmd":"realtime","type":"start"}"#,
    #"{"cmd":"realtime","type":"continue"}"#, #"{"cmd":"realtime","type":"stop"}"#,
]
for c in commands { send(c); wait(0.03) }
wait(0.4)
let expected: [[UInt8]] = [[0x90, 60, 100], [0x80, 60, 0], [0xB0, 1, 64], [0xB0, 70, 127], [0xB0, 71, 0],
                           [0xE0, 0, 0], [0xE0, 0, 0x40], [0xFA], [0xFB], [0xFC]]
check(capturedBytes() == expected, "byte-exact messages in order (got \(capturedBytes()))")
check(eventsNamed("sent").count == expected.count && eventsNamed("sent").allSatisfy { $0["status"] as? Int == 0 }, "every send reported noErr")
check(eventsNamed("echo").count == expected.count, "every message seen as THRU echo (\(eventsNamed("echo").count))")
check(bystanderHits == 0, "bystander port received nothing")

// 2b. Presence probe: Active Sensing on the selected port only, not reported as "sent", its echo flagged.
resetCapture()
send(#"{"cmd":"probe"}"#); wait(0.3)
check(capturedBytes() == [[0xFE]], "probe sends Active Sensing (got \(capturedBytes()))")
check(eventsNamed("sent").isEmpty, "probe is not reported as a sent message")
check(eventsNamed("echo").last?["probe"] as? Bool == true, "probe echo is flagged")
check(bystanderHits == 0, "bystander port received no probe")

// 3. Invalid input never reaches the wire.
resetCapture()
send(#"{"cmd":"cc","channel":1,"controller":70,"value":300}"#)
send(#"{"cmd":"note","channel":0,"note":60,"velocity":100}"#)
send(#"{"cmd":"sysex"}"#)
send(#"{"cmd":"realtime","type":"activeSensing"}"#)
wait(0.3)
check(capturedBytes().isEmpty, "invalid commands sent nothing")
check(eventsNamed("error").count == 4, "four errors reported")

// 4. Held notes are released by allNotesOff.
resetCapture()
send(#"{"cmd":"note","channel":3,"note":48,"velocity":90}"#); wait(0.05)
send(#"{"cmd":"allNotesOff"}"#); wait(0.2)
check(capturedBytes() == [[0x92, 48, 90], [0x82, 48, 0]], "all notes off releases held note")

// 5. Device clock: Start then 24 pulses per beat, steady spacing; Stop on clockStop.
resetCapture()
// Beats at absolute deadlines (Live's transport follows the audio clock): beat 2 arrives 30 ms late,
// beat 3 never arrives; the flywheel must keep perfect spacing anyway.
let beatStart = DispatchTime.now().uptimeNanoseconds
for (i, lateMs) in [(0, 0), (1, 0), (2, 30), (4, 0)] {
    let deadline = beatStart + UInt64(i) * 500_000_000 + UInt64(lateMs) * 1_000_000
    while DispatchTime.now().uptimeNanoseconds < deadline { usleep(200) }
    send(#"{"cmd":"beat","bpm":120,"start":\#(i == 0)}"#)
}
while DispatchTime.now().uptimeNanoseconds < beatStart + 2_490_000_000 { usleep(200) }
send(#"{"cmd":"clockStop","stop":true}"#); wait(0.2)
let clockBytes = capturedBytes()
check(clockBytes.first == [0xFA], "clock run begins with Start")
check(clockBytes.last == [0xFC], "clock run ends with Stop")
let pulses = clockBytes.filter { $0 == [0xF8] }.count
check(pulses >= 118 && pulses <= 122, "5 beats × 24 pulses despite a late and a missing beat message (got \(pulses))")
lock.lock()
let pulseTimes = received.filter { $0.bytes == [0xF8] }.map(\.time)
lock.unlock()
let gaps = zip(pulseTimes.dropFirst(), pulseTimes).map { Double($0 - $1) / 1e6 }
let inBeatGaps = gaps
let meanGap = inBeatGaps.reduce(0, +) / Double(max(1, inBeatGaps.count))
let worst = inBeatGaps.map { abs($0 - 20.833) }.max() ?? 99
check(abs(meanGap - 20.833) < 0.5, "mean pulse spacing ≈ 20.83 ms at 120 bpm (got \(meanGap))")
check(worst < 0.6, "pulse spacing deviation < 0.6 ms with late/missing beats (worst \(worst))")
if ProcessInfo.processInfo.environment["GAPS"] != nil { print(gaps.enumerated().filter { abs($0.element - 20.833) > 0.5 }.map { "#\($0.offset):\(String(format: "%.2f", $0.element))" }) }
print(String(format: "  clock: %d pulses, mean %.3f ms, worst deviation %.3f ms", pulses, meanGap, worst))

// 6. A foreign clock on the echo input blocks the device clock.
resetCapture()
lock.lock(); echoEnabled = false; lock.unlock()
for _ in 0..<40 {
    var list = MIDIEventList()
    var word: UInt32 = 0x10F8_0000
    let packet = MIDIEventListInit(&list, ._1_0)
    _ = MIDIEventListAdd(&list, MemoryLayout<MIDIEventList>.size, packet, 0, 1, &word)
    MIDIReceivedEventList(thruSource, &list)
    wait(0.01)
}
send(#"{"cmd":"beat","bpm":120,"start":true}"#); wait(0.3)
check(capturedBytes().isEmpty, "device clock refuses to start while another clock arrives")
check(eventsNamed("clock").contains { ($0["state"] as? String ?? "").contains("another clock") }, "blocked state reported")

// 7. Port disappears: helper reports it offline.
MIDIEndpointDispose(destination)
wait(0.5)
check(eventsNamed("selected").last?["online"] as? Bool == false, "disposed port reported offline")

send(#"{"cmd":"quit"}"#)
helper.waitUntilExit()
check(helper.terminationStatus == 0, "helper exits cleanly")
MIDIEndpointDispose(thruSource); MIDIEndpointDispose(bystander)
try? FileManager.default.removeItem(at: lockDirectory)
print("integration (virtual ports): \(passes) passed, \(failures) failed")
exit(failures == 0 ? 0 : 1)
