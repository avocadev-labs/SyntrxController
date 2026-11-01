import Foundation

/// Pairs messages that come back on the destination's companion input (a MIDI THRU loop) with the ones we sent.
/// An echo proves the bytes reached a loop on that cable; it does NOT prove the synth processed them.
struct EchoMatcher {
    private var pending: [(bytes: [UInt8], sentAt: UInt64)] = []
    let windowNs: UInt64

    init(windowNs: UInt64 = Config.echoWindowNs) { self.windowNs = windowNs }

    /// Records a sent message. Clock pulses are tracked by `ClockWatch` instead.
    mutating func sent(_ bytes: [UInt8], at time: UInt64) {
        guard bytes != [Realtime.clock.status] else { return }
        expire(before: time)
        pending.append((bytes, time))
    }

    /// Returns the round-trip latency in milliseconds when `bytes` is the echo of a pending sent message.
    mutating func received(_ bytes: [UInt8], at time: UInt64) -> Double? {
        expire(before: time)
        guard let index = pending.firstIndex(where: { $0.bytes == bytes }) else { return nil }
        let sentAt = pending.remove(at: index).sentAt
        return Double(time &- sentAt) / 1_000_000
    }

    /// Messages still waiting for an echo (for tests and diagnostics).
    var pendingCount: Int { pending.count }

    private mutating func expire(before time: UInt64) {
        pending.removeAll { time > $0.sentAt && time - $0.sentAt > windowNs }
    }
}

/// Counts MIDI clock pulses sent by us and received back through the THRU loop.
/// More pulses arriving than we sent means a second clock stream (for example Live's own MIDI Sync) reaches the synth.
struct ClockWatch {
    private var sentTimes: [UInt64] = []
    private var receivedTimes: [UInt64] = []
    let windowNs: UInt64
    let margin: Int

    init(windowNs: UInt64 = Config.clockWatchWindowNs, margin: Int = Config.foreignClockMargin) {
        self.windowNs = windowNs
        self.margin = margin
    }

    mutating func sentPulse(at time: UInt64) { sentTimes.append(time); trim(time) }
    mutating func receivedPulse(at time: UInt64) { receivedTimes.append(time); trim(time) }

    /// Pulses received inside the window (also those that are not ours).
    func receivedCount(at time: UInt64) -> Int { receivedTimes.filter { time - $0 <= windowNs }.count }

    /// True when a clock stream other than ours is arriving.
    func foreignClock(at time: UInt64) -> Bool {
        let sent = sentTimes.filter { time - $0 <= windowNs }.count
        return receivedCount(at: time) > sent + margin
    }

    private mutating func trim(_ now: UInt64) {
        sentTimes.removeAll { now > $0 && now - $0 > windowNs }
        receivedTimes.removeAll { now > $0 && now - $0 > windowNs }
    }
}
