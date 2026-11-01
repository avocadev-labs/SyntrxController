import Foundation

/// Flywheel MIDI clock planner.
///
/// The helper schedules clock pulses itself at the current tempo, always about a beat ahead. Live's beat events
/// (via Max and Node, a few ms of jitter, occasionally late or missing) do not trigger pulses; they only
/// re-phase the flywheel by a small clamped step and update the tempo. A jump larger than a quarter beat
/// (relocation) resyncs. Pulse spacing therefore stays exact even when the beat messages are not.
struct ClockPlanner {
    enum Sync: Equatable {
        /// Shift every not-yet-sent pulse by this many nanoseconds (may be negative).
        case shift(Int64)
        /// Drop pending pulses and restart from this beat time.
        case resync(UInt64)
    }

    let ticksPerBeat: Int
    let correction: Double
    let maxStepNs: Double
    private(set) var bpm = 120.0
    /// Start time of the next beat not yet planned.
    private(set) var nextBeatStart: UInt64 = 0
    /// Start times of planned beats, newest last (kept short).
    private var plannedStarts: [UInt64] = []

    init(ticksPerBeat: Int = Config.clockTicksPerBeat, correction: Double = Config.clockPhaseCorrection,
         maxStepNs: Double = Config.clockMaxPhaseStepNs) {
        self.ticksPerBeat = ticksPerBeat
        self.correction = correction
        self.maxStepNs = maxStepNs
    }

    var beatNs: Double { 60.0 / bpm * 1_000_000_000 }

    /// Starts the flywheel with a beat at `time`; returns that beat's pulse times.
    mutating func start(at time: UInt64, bpm: Double) -> [UInt64] {
        self.bpm = bpm
        plannedStarts.removeAll()
        nextBeatStart = time
        return extend()
    }

    /// Plans the next beat at the current tempo; returns its pulse times (the first one is the beat).
    mutating func extend() -> [UInt64] {
        let start = nextBeatStart
        let spacing = beatNs / Double(ticksPerBeat)
        plannedStarts.append(start)
        if plannedStarts.count > 4 { plannedStarts.removeFirst() }
        nextBeatStart = start + UInt64(beatNs.rounded())
        return (0..<ticksPerBeat).map { start + UInt64((Double($0) * spacing).rounded()) }
    }

    /// Compares a beat event arriving at `time` with the planned beats and returns the correction.
    mutating func sync(at time: UInt64, bpm newBpm: Double) -> Sync {
        bpm = newBpm
        let candidates = plannedStarts + [nextBeatStart]
        let nearest = candidates.min { Self.distance($0, time) < Self.distance($1, time) } ?? time
        let error = Double(Int64(bitPattern: time &- nearest))
        if abs(error) > beatNs / 4 {
            return .resync(time)
        }
        let step = max(-maxStepNs, min(maxStepNs, error * correction))
        let shift = Int64(step.rounded())
        nextBeatStart = UInt64(Int64(nextBeatStart) + shift)
        plannedStarts = plannedStarts.map { UInt64(Int64($0) + shift) }
        return .shift(shift)
    }

    private static func distance(_ a: UInt64, _ b: UInt64) -> UInt64 { a > b ? a - b : b - a }
}
