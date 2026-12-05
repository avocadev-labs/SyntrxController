import Foundation

// syntrx-midi: CoreMIDI bridge for the SYNTRX II Max for Live device.
// Reads one JSON command per line on stdin, writes one JSON event per line on stdout.
// Exits (releasing held notes) when stdin closes, so it never outlives Node for Max.

let engine: MidiEngine
do {
    engine = try MidiEngine()
} catch {
    EventWriter.emit("error", ["msg": "\(error)"])
    exit(1)
}
EventWriter.emit("ready", ["version": "1.0.0", "pid": Int(getpid())])

let decoder = JSONDecoder()
Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        guard !line.isEmpty else { continue }
        do {
            let command = try decoder.decode(Command.self, from: Data(line.utf8))
            engine.perform(try Action.parse(command))
        } catch {
            EventWriter.emit("error", ["msg": "\(error)", "line": line])
        }
    }
    engine.perform(.quit)
}
// CoreMIDI delivers port-change notifications on the run loop that created the client: run it.
RunLoop.main.run()
