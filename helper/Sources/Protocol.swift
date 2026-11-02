import Foundation

/// One JSON line from the Node for Max bridge on stdin.
struct Command: Decodable {
    let cmd: String
    var uid: Int32?
    var name: String?
    var channel: Int?
    var note: Int?
    var velocity: Int?
    var controller: Int?
    var value: Int?
    var type: String?
    var bpm: Double?
    var start: Bool?
    var stop: Bool?
}

enum CommandError: Error, CustomStringConvertible {
    case missing(String)
    case unknown(String)
    case invalid(String)

    var description: String {
        switch self {
        case let .missing(field): return "missing field \(field)"
        case let .unknown(cmd): return "unknown command \(cmd)"
        case let .invalid(text): return text
        }
    }
}

/// A command after boundary validation.
enum Action: Equatable {
    case list
    case select(uid: Int32?, name: String?)
    case send(MidiMessage)
    case allNotesOff
    case beat(bpm: Double, sendStart: Bool)
    case clockStop(sendStop: Bool)
    case probe
    case quit

    /// Parses and validates one command; nothing invalid gets past this point.
    static func parse(_ command: Command) throws -> Action {
        func need<T>(_ value: T?, _ field: String) throws -> T {
            guard let value else { throw CommandError.missing(field) }
            return value
        }
        switch command.cmd {
        case "list": return .list
        case "select":
            guard command.uid != nil || command.name != nil else { throw CommandError.missing("uid or name") }
            return .select(uid: command.uid, name: command.name)
        case "note":
            let channel = try need(command.channel, "channel"), note = try need(command.note, "note")
            let velocity = try need(command.velocity, "velocity")
            let message: MidiMessage = velocity == 0 ? .noteOff(channel: channel, note: note)
                                                     : .noteOn(channel: channel, note: note, velocity: velocity)
            return .send(try message.validated())
        case "cc":
            return .send(try MidiMessage.controlChange(channel: try need(command.channel, "channel"),
                                                       controller: try need(command.controller, "controller"),
                                                       value: try need(command.value, "value")).validated())
        case "bend":
            return .send(try MidiMessage.pitchBend(channel: try need(command.channel, "channel"),
                                                   value: try need(command.value, "value")).validated())
        case "realtime":
            let name = try need(command.type, "type")
            guard let kind = Realtime(rawValue: name), Realtime.transport.contains(kind) else {
                throw CommandError.invalid("realtime type must be start, continue or stop")
            }
            return .send(.realtime(kind))
        case "allNotesOff": return .allNotesOff
        case "beat":
            let bpm = try need(command.bpm, "bpm")
            guard Config.tempoRange.contains(bpm) else { throw CommandError.invalid("bpm \(bpm) outside \(Config.tempoRange)") }
            return .beat(bpm: bpm, sendStart: command.start ?? false)
        case "clockStop": return .clockStop(sendStop: command.stop ?? false)
        case "probe": return .probe
        case "quit": return .quit
        default: throw CommandError.unknown(command.cmd)
        }
    }
}

/// Writes one JSON object per line to stdout for the Node bridge.
enum EventWriter {
    private static let lock = NSLock()

    static func emit(_ event: String, _ fields: [String: Any] = [:]) {
        var object = fields
        object["ev"] = event
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else { return }
        lock.lock()
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data([0x0A]))
        lock.unlock()
    }
}
