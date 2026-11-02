import CoreMIDI
import Foundation

/// A CoreMIDI destination as shown in the device's port menu.
struct PortInfo: Equatable {
    let uid: Int32
    let name: String
    let ref: MIDIEndpointRef

    var json: [String: Any] { ["uid": uid, "name": name] }
}

/// Owns the CoreMIDI client. Sends only to the one selected destination, never anywhere else,
/// and listens only to the input that belongs to the same cable/entity, to observe a MIDI THRU echo.
final class MidiEngine {
    private var client = MIDIClientRef()
    private var outPort = MIDIPortRef()
    private var inPort = MIDIPortRef()
    private let queue = DispatchQueue(label: "syntrx-midi.engine")
    private var selected: PortInfo?
    private var wantedUID: Int32?
    private var wantedName: String?
    private var echoSources: [MIDIEndpointRef] = []
    private var echoes = EchoMatcher()
    private var clockWatch = ClockWatch()
    private var heldNotes: Set<[Int]> = []                 // [channel, note]
    private var planner = ClockPlanner()
    private var clockTimer: DispatchSourceTimer?
    private var pendingPulses: [UInt64] = []
    private var clockRunning = false
    private var clockLock: ClockOwnerLock?
    private var lastBpm = 0.0
    private var lastClockReport: UInt64 = 0
    private var lastScheduledPulse: UInt64 = 0
    private var foreignReported = false

    init() throws {
        var status = MIDIClientCreateWithBlock("SYNTRX Controller" as CFString, &client) { [weak self] _ in
            self?.queue.async { self?.portsChanged() }
        }
        guard status == noErr else { throw CommandError.invalid("MIDIClientCreate failed \(status)") }
        status = MIDIOutputPortCreate(client, "out" as CFString, &outPort)
        guard status == noErr else { throw CommandError.invalid("MIDIOutputPortCreate failed \(status)") }
        status = MIDIInputPortCreateWithProtocol(client, "thru-echo" as CFString, ._1_0, &inPort) { [weak self] list, _ in
            let now = DispatchTime.now().uptimeNanoseconds
            var messages: [[UInt8]] = []
            for packet in list.unsafeSequence() {
                withUnsafeBytes(of: packet.pointee.words) { raw in
                    let words = raw.bindMemory(to: UInt32.self)
                    var index = 0
                    while index < Int(packet.pointee.wordCount) {
                        if let bytes = UMPDecoder.bytes(fromWord: words[index]) { messages.append(bytes) }
                        index += Self.wordsInPacket(words[index])
                    }
                }
            }
            self?.queue.async { messages.forEach { self?.received($0, at: now) } }
        }
        guard status == noErr else { throw CommandError.invalid("MIDIInputPortCreate failed \(status)") }
    }

    /// Runs `body` on the engine queue; every public entry point goes through here.
    func perform(_ action: Action) { queue.async { self.handle(action) } }

    // MARK: - Commands

    private func handle(_ action: Action) {
        switch action {
        case .list: emitPorts()
        case let .select(uid, name): select(uid: uid, name: name)
        case let .send(message): send(message)
        case .allNotesOff: releaseHeldNotes()
        case let .beat(bpm, sendStart): beat(bpm: bpm, sendStart: sendStart)
        case let .clockStop(sendStop): stopClock(sendStop: sendStop)
        case .probe: probe()
        case .quit:
            stopClock(sendStop: false)
            releaseHeldNotes()
            exit(0)
        }
    }

    private func select(uid: Int32?, name: String?) {
        stopClock(sendStop: false)
        releaseHeldNotes()
        wantedUID = uid
        wantedName = name
        bind()
    }

    private func send(_ message: MidiMessage) {
        switch message {
        case let .noteOn(channel, note, _): heldNotes.insert([channel, note])
        case let .noteOff(channel, note): heldNotes.remove([channel, note])
        default: break
        }
        transmit(message.bytes, report: true)
    }

    /// Sends the presence probe without reporting it; only its THRU echo is reported (flagged "probe").
    private func probe() {
        guard selected != nil else { return }
        transmit([Config.probe.status], report: false)
    }

    private func releaseHeldNotes() {
        for held in heldNotes.sorted(by: { $0.lexicographicallyPrecedes($1) }) {
            transmit(MidiMessage.noteOff(channel: held[0], note: held[1]).bytes, report: true)
        }
        heldNotes.removeAll()
    }

    // MARK: - Ports

    private func destinations() -> [PortInfo] {
        (0..<MIDIGetNumberOfDestinations()).map(MIDIGetDestination).compactMap { ref in
            guard Self.integer(ref, kMIDIPropertyOffline) == 0 else { return nil }
            return PortInfo(uid: Self.integer(ref, kMIDIPropertyUniqueID), name: Self.string(ref, kMIDIPropertyDisplayName), ref: ref)
        }
    }

    private func emitPorts() {
        let selectedJSON: Any = selected.map { $0.json.merging(["online": true]) { a, _ in a } }
            ?? (wantedName.map { ["uid": wantedUID ?? 0, "name": $0, "online": false] as [String: Any] } ?? NSNull())
        EventWriter.emit("ports", ["destinations": destinations().map(\.json), "selected": selectedJSON])
    }

    private func portsChanged() {
        let previous = selected
        bind()
        if previous != selected { emitPorts() }
    }

    /// Resolves the wanted port: exact unique ID first, then display name (IDs can change when a cable moves).
    private func bind() {
        let all = destinations()
        let match = all.first { $0.uid == wantedUID } ?? all.first { $0.name == wantedName }
        let assignments = IdentityAssignments.load()
        let identity = match.flatMap { IdentityAssignments.covering($0.uid, in: assignments) }
        if match != selected {
            echoSources.forEach { MIDIPortDisconnectSource(inPort, $0) }
            echoSources = match.map { companionSources(of: $0, physical: identity.flatMap { id in all.first { $0.uid == id.interfaceUID } }) } ?? []
            echoSources.forEach { MIDIPortConnectSource(inPort, $0, nil) }
            echoes = EchoMatcher()
            clockWatch = ClockWatch()
            if selected != nil && match == nil { stopClock(sendStop: false) }
            selected = match
        }
        EventWriter.emit("selected", [
            "uid": match?.uid ?? wantedUID ?? 0,
            "name": match?.name ?? wantedName ?? "",
            "online": match != nil,
            "echoInput": !echoSources.isEmpty,
            "assignedTo": identity?.instrument ?? NSNull(),
        ])
    }

    /// Sources on the same USB entity as the destination (the IN of the same cable); falls back to an equal name,
    /// then, for a MIDI Identity virtual port, to the IN of the physical interface it forwards to.
    private func companionSources(of port: PortInfo, physical: PortInfo?) -> [MIDIEndpointRef] {
        let sources = (0..<MIDIGetNumberOfSources()).map(MIDIGetSource)
        let sameEntity = Self.entitySources(of: port.ref, among: sources)
        if !sameEntity.isEmpty { return sameEntity }
        let sameName = sources.filter { Self.string($0, kMIDIPropertyDisplayName) == port.name }
        if !sameName.isEmpty { return sameName }
        guard let physical, physical != port else { return [] }
        return Self.entitySources(of: physical.ref, among: sources)
    }

    private static func entitySources(of destination: MIDIEndpointRef, among sources: [MIDIEndpointRef]) -> [MIDIEndpointRef] {
        var entity = MIDIEntityRef()
        guard MIDIEndpointGetEntity(destination, &entity) == noErr, entity != 0 else { return [] }
        return sources.filter { source in
            var sourceEntity = MIDIEntityRef()
            return MIDIEndpointGetEntity(source, &sourceEntity) == noErr && sourceEntity == entity
        }
    }

    // MARK: - Transmit / receive

    /// Sends to the selected port only. `at` is an uptime-nanosecond send time (nil = now).
    @discardableResult
    private func transmit(_ bytes: [UInt8], report: Bool, at sendTime: UInt64? = nil) -> OSStatus {
        let now = sendTime ?? DispatchTime.now().uptimeNanoseconds
        guard let port = selected else {
            if report { EventWriter.emit("sent", Self.sentFields(bytes, status: -1, note: "no MIDI port connected")) }
            return -1
        }
        var list = MIDIPacketList()
        let packet = MIDIPacketListInit(&list)
        _ = MIDIPacketListAdd(&list, MemoryLayout<MIDIPacketList>.size, packet, sendTime.map(Self.hostTime) ?? 0, bytes.count, bytes)
        let status = MIDISend(outPort, port.ref, &list)
        if status == noErr {
            if bytes == [Realtime.clock.status] { clockWatch.sentPulse(at: now) } else { echoes.sent(bytes, at: now) }
        }
        if report { EventWriter.emit("sent", Self.sentFields(bytes, status: status, port: port.name)) }
        return status
    }

    private func received(_ bytes: [UInt8], at time: UInt64) {
        if bytes == [Realtime.clock.status] {
            clockWatch.receivedPulse(at: time)
            checkForeignClock(at: time)
            return
        }
        if let ms = echoes.received(bytes, at: time) {
            EventWriter.emit("echo", ["bytes": bytes.map(Int.init), "text": MidiMessage.describe(bytes), "ms": (ms * 10).rounded() / 10,
                                      "probe": bytes == [Config.probe.status]])
        } else {
            EventWriter.emit("foreign", ["bytes": bytes.map(Int.init), "text": MidiMessage.describe(bytes)])
        }
    }

    // MARK: - Clock

    /// A beat event from Live. Starts the flywheel on the first beat, afterwards only re-phases it.
    private func beat(bpm: Double, sendStart: Bool) {
        let now = DispatchTime.now().uptimeNanoseconds
        // Constant send-ahead latency lets even a beat's first pulse go out with an exact timestamp.
        let beatTime = now + Config.clockSendAheadNs
        lastBpm = bpm
        guard clockRunning else {
            guard let port = selected else { return reportClock(state: "no port") }
            if clockWatch.foreignClock(at: now) { return reportClock(state: "blocked: another clock reaches this port") }
            let lock = ClockOwnerLock(portID: port.uid)
            guard lock.acquire() else { return reportClock(state: "blocked: another SYNTRX Controller owns clock on this port") }
            clockLock = lock
            clockRunning = true
            if sendStart { transmit(MidiMessage.realtime(.start).bytes, report: true) }
            pendingPulses = planner.start(at: beatTime, bpm: bpm) + planner.extend()
            armTimer()
            return reportClock(state: "running")
        }
        switch planner.sync(at: beatTime, bpm: bpm) {
        case let .shift(ns):
            pendingPulses = pendingPulses.map { UInt64(Int64($0) + ns) }
        case let .resync(time):
            pendingPulses = planner.start(at: time, bpm: bpm) + planner.extend()
        }
        armTimer()
        if now - lastClockReport >= Config.clockReportIntervalNs { reportClock(state: "running") }
    }

    private func armTimer() {
        clockTimer?.cancel()
        guard let next = pendingPulses.first else { return }
        let timer = DispatchSource.makeTimerSource(flags: .strict, queue: queue)
        let wake = next > Config.clockSendAheadNs ? next - Config.clockSendAheadNs : next
        timer.schedule(deadline: DispatchTime(uptimeNanoseconds: wake), leeway: .nanoseconds(0))
        timer.setEventHandler { [weak self] in self?.firePulse() }
        clockTimer = timer
        timer.resume()
    }

    private func firePulse() {
        guard clockRunning, !pendingPulses.isEmpty else { return }
        let pulse = max(pendingPulses.removeFirst(), DispatchTime.now().uptimeNanoseconds)
        lastScheduledPulse = pulse
        transmit([Realtime.clock.status], report: false, at: pulse)
        if pendingPulses.count < planner.ticksPerBeat { pendingPulses += planner.extend() }   // flywheel: stay a beat ahead
        armTimer()
    }

    private func stopClock(sendStop: Bool) {
        clockTimer?.cancel()
        clockTimer = nil
        pendingPulses.removeAll()
        guard clockRunning else { return }
        clockRunning = false
        // Stamped after the last pulse already handed to CoreMIDI so Stop never overtakes a clock pulse.
        let stopTime = max(DispatchTime.now().uptimeNanoseconds, lastScheduledPulse + 1_000)
        if sendStop { transmit(MidiMessage.realtime(.stop).bytes, report: true, at: stopTime) }
        clockLock?.release()
        clockLock = nil
        reportClock(state: "stopped")
    }

    private func checkForeignClock(at time: UInt64) {
        let foreign = clockWatch.foreignClock(at: time)
        guard foreign != foreignReported else { return }
        foreignReported = foreign
        if foreign && clockRunning {
            stopClock(sendStop: false)
            reportClock(state: "stopped: another clock reaches this port")
        } else {
            reportClock(state: clockRunning ? "running" : "stopped")
        }
    }

    private func reportClock(state: String) {
        let now = DispatchTime.now().uptimeNanoseconds
        lastClockReport = now
        EventWriter.emit("clock", [
            "state": state,
            "running": clockRunning,
            "bpm": lastBpm,
            "foreign": clockWatch.foreignClock(at: now),
            "receivedPerSecond": clockWatch.receivedCount(at: now),
        ])
    }

    // MARK: - Helpers

    private static func sentFields(_ bytes: [UInt8], status: OSStatus, port: String = "", note: String = "") -> [String: Any] {
        ["bytes": bytes.map(Int.init), "text": MidiMessage.describe(bytes), "status": Int(status), "port": port,
         "note": note, "time": Date().timeIntervalSince1970 * 1000]
    }

    private static let timebase: mach_timebase_info_data_t = {
        var info = mach_timebase_info_data_t()
        mach_timebase_info(&info)
        return info
    }()

    /// Converts uptime nanoseconds (DispatchTime) to mach host time for CoreMIDI timestamps.
    private static func hostTime(_ nanoseconds: UInt64) -> MIDITimeStamp {
        nanoseconds * UInt64(timebase.denom) / UInt64(timebase.numer)
    }

    /// Length in 32-bit words of the UMP that starts with `word` (MIDI 2.0 spec, table of message types).
    private static func wordsInPacket(_ word: UInt32) -> Int {
        switch word >> 28 {
        case 0x0, 0x1, 0x2, 0x6, 0x7: return 1
        case 0x3, 0x4, 0x8, 0x9, 0xA: return 2
        case 0xB, 0xC: return 3
        default: return 4
        }
    }

    private static func integer(_ object: MIDIObjectRef, _ key: CFString) -> Int32 {
        var value: Int32 = 0
        MIDIObjectGetIntegerProperty(object, key, &value)
        return value
    }

    private static func string(_ object: MIDIObjectRef, _ key: CFString) -> String {
        var value: Unmanaged<CFString>?
        guard MIDIObjectGetStringProperty(object, key, &value) == noErr, let value else { return "" }
        return value.takeRetainedValue() as String
    }
}
