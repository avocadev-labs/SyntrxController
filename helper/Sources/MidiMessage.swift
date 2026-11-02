import Foundation

/// MIDI system realtime messages the controller may send.
enum Realtime: String, CaseIterable {
    case clock, start, `continue`, stop, activeSensing

    var status: UInt8 {
        switch self {
        case .clock: return 0xF8
        case .start: return 0xFA
        case .continue: return 0xFB
        case .stop: return 0xFC
        case .activeSensing: return 0xFE
        }
    }

    /// Transport messages a "realtime" command may request; clock and the presence probe belong to the helper.
    static let transport: Set<Realtime> = [.start, .continue, .stop]
}

enum MidiMessageError: Error, Equatable, CustomStringConvertible {
    case outOfRange(field: String, value: Int, range: ClosedRange<Int>)

    var description: String {
        switch self {
        case let .outOfRange(field, value, range): return "\(field) \(value) outside \(range.lowerBound)...\(range.upperBound)"
        }
    }
}

/// The MIDI 1.0 messages documented for the SYNTRX II (manual p. 24/26) plus realtime transport and clock.
/// Channels are 1-16 at this API; encoding converts to the 0-15 nibble.
enum MidiMessage: Equatable {
    case noteOn(channel: Int, note: Int, velocity: Int)
    case noteOff(channel: Int, note: Int)
    case controlChange(channel: Int, controller: Int, value: Int)
    /// -8192 (full down) ... 0 (centre) ... 8191 (full up).
    case pitchBend(channel: Int, value: Int)
    case realtime(Realtime)

    static let channelRange = 1...16
    static let dataRange = 0...127
    static let velocityRange = 1...127
    static let bendRange = -8192...8191

    /// Validates every field, so nothing out of range ever reaches the wire.
    func validated() throws -> MidiMessage {
        switch self {
        case let .noteOn(channel, note, velocity):
            try Self.check("channel", channel, Self.channelRange)
            try Self.check("note", note, Self.dataRange)
            try Self.check("velocity", velocity, Self.velocityRange)
        case let .noteOff(channel, note):
            try Self.check("channel", channel, Self.channelRange)
            try Self.check("note", note, Self.dataRange)
        case let .controlChange(channel, controller, value):
            try Self.check("channel", channel, Self.channelRange)
            try Self.check("controller", controller, Self.dataRange)
            try Self.check("value", value, Self.dataRange)
        case let .pitchBend(channel, value):
            try Self.check("channel", channel, Self.channelRange)
            try Self.check("bend", value, Self.bendRange)
        case .realtime:
            break
        }
        return self
    }

    /// Raw MIDI 1.0 bytes. Call `validated()` first; this does not range-check.
    var bytes: [UInt8] {
        switch self {
        case let .noteOn(channel, note, velocity):
            return [0x90 | UInt8(channel - 1), UInt8(note), UInt8(velocity)]
        case let .noteOff(channel, note):
            return [0x80 | UInt8(channel - 1), UInt8(note), 0]
        case let .controlChange(channel, controller, value):
            return [0xB0 | UInt8(channel - 1), UInt8(controller), UInt8(value)]
        case let .pitchBend(channel, value):
            let raw = value + 8192
            return [0xE0 | UInt8(channel - 1), UInt8(raw & 0x7F), UInt8(raw >> 7)]
        case let .realtime(kind):
            return [kind.status]
        }
    }

    private static func check(_ field: String, _ value: Int, _ range: ClosedRange<Int>) throws {
        guard range.contains(value) else { throw MidiMessageError.outOfRange(field: field, value: value, range: range) }
    }

    /// Human-readable form of raw bytes for the diagnostics panel.
    static func describe(_ bytes: [UInt8]) -> String {
        guard let status = bytes.first else { return "empty" }
        let hex = bytes.map { String(format: "%02X", $0) }.joined(separator: " ")
        let channel = Int(status & 0x0F) + 1
        let name: String
        switch status & 0xF0 {
        case 0x80 where bytes.count >= 2: name = "Note Off \(noteName(Int(bytes[1]))) ch\(channel)"
        case 0x90 where bytes.count >= 3:
            name = bytes[2] == 0 ? "Note Off \(noteName(Int(bytes[1]))) ch\(channel)"
                                 : "Note On \(noteName(Int(bytes[1]))) vel \(bytes[2]) ch\(channel)"
        case 0xB0 where bytes.count >= 3: name = "CC\(bytes[1]) = \(bytes[2]) ch\(channel)"
        case 0xE0 where bytes.count >= 3: name = "Pitch Bend \((Int(bytes[2]) << 7 | Int(bytes[1])) - 8192) ch\(channel)"
        case 0xF0:
            name = Realtime.allCases.first { $0.status == status }.map { "\($0.rawValue.capitalized) (realtime)" } ?? "System"
        default: name = "Other"
        }
        return "\(name) [\(hex)]"
    }

    /// Ableton naming: note 60 = C3.
    static func noteName(_ note: Int) -> String {
        let names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
        return "\(names[note % 12])\(note / 12 - 2)"
    }
}

/// Converts CoreMIDI Universal MIDI Packet words (MIDI 1.0 protocol) back into MIDI 1.0 byte messages.
enum UMPDecoder {
    /// Returns nil for packet types the helper does not track (SysEx, utility, MIDI 2.0 voice).
    static func bytes(fromWord word: UInt32) -> [UInt8]? {
        let type = word >> 28
        let status = UInt8((word >> 16) & 0xFF)
        let data1 = UInt8((word >> 8) & 0x7F)
        let data2 = UInt8(word & 0x7F)
        switch type {
        case 0x1:                                           // system common / realtime
            switch status {
            case 0xF8...0xFF: return [status]
            case 0xF1, 0xF3: return [status, data1]
            case 0xF2: return [status, data1, data2]
            default: return [status]
            }
        case 0x2:                                           // MIDI 1.0 channel voice
            switch status & 0xF0 {
            case 0xC0, 0xD0: return [status, data1]
            default: return [status, data1, data2]
            }
        default:
            return nil
        }
    }
}
