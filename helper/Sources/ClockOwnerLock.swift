import Foundation

/// An advisory per-port lock so only one SYNTRX Controller instance generates MIDI clock for a destination.
/// Uses flock(2): the OS releases it automatically if the owning helper process dies.
final class ClockOwnerLock {
    private var descriptor: Int32 = -1
    let path: URL

    /// - Parameter portID: CoreMIDI unique ID of the destination.
    init(portID: Int32, directory: URL = Config.supportDirectory) {
        path = directory.appendingPathComponent("clock-\(portID).lock")
    }

    deinit { release() }

    /// Takes the lock. Returns false when another process already owns clock on this port.
    func acquire() -> Bool {
        if descriptor >= 0 { return true }
        try? FileManager.default.createDirectory(at: path.deletingLastPathComponent(), withIntermediateDirectories: true)
        let fd = open(path.path, O_CREAT | O_RDWR, 0o644)
        guard fd >= 0 else { return false }
        guard flock(fd, LOCK_EX | LOCK_NB) == 0 else {
            close(fd)
            return false
        }
        descriptor = fd
        return true
    }

    func release() {
        guard descriptor >= 0 else { return }
        flock(descriptor, LOCK_UN)
        close(descriptor)
        descriptor = -1
    }

    var isHeld: Bool { descriptor >= 0 }
}
