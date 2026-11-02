import Foundation

/// Tunable constants for the syntrx-midi helper. Everything time-based is in nanoseconds.
enum Config {
    /// MIDI clock resolution: 24 pulses per quarter note (MIDI 1.0 spec).
    static let clockTicksPerBeat = 24
    /// A received message counts as the THRU echo of a sent one only inside this window.
    static let echoWindowNs: UInt64 = 250_000_000
    /// Fraction of a beat's arrival jitter the clock corrects per beat (phase-lock smoothing).
    static let clockPhaseCorrection = 0.125
    /// Largest phase correction (ns) applied per beat event, so a late or early beat message barely moves the clock.
    static let clockMaxPhaseStepNs = 500_000.0
    /// Clock pulses are handed to CoreMIDI this early with an exact timestamp, so timer wake-up jitter does not reach the wire.
    static let clockSendAheadNs: UInt64 = 5_000_000
    /// Sliding window used to compare sent and received MIDI clock pulses.
    static let clockWatchWindowNs: UInt64 = 1_000_000_000
    /// More received than sent clock pulses per window than this means a second clock stream reaches the synth.
    static let foreignClockMargin = 6
    /// How often the helper reports clock state while the device clock runs.
    static let clockReportIntervalNs: UInt64 = 1_000_000_000
    /// Accepted tempo range for the device clock (Live's own limits).
    static let tempoRange: ClosedRange<Double> = 20...999
    /// Presence probe sent to the selected port on request; its THRU echo shows the SYNTRX loop is live.
    /// Active Sensing: the SYNTRX firmware's realtime handler only acts on F8/FA/FB/FC, Live ignores it on input,
    /// and it is not SysEx (F7 re-dispatches the previous message) nor a CC that Live could record or map.
    static let probe = Realtime.activeSensing
    /// MIDI Identity (Avocado MIDI Hub): named virtual ports forwarding to a physical interface.
    static let identityDefaultsDomain = ProcessInfo.processInfo.environment["SYNTRX_IDENTITY_DOMAIN"] ?? "com.dor.avocadomidihub"
    static let identityDefaultsKey = "identity.assignments.v1"
    /// Lock files that keep two device instances from clocking the same port.
    /// SYNTRX_SUPPORT_DIR overrides it (tests use a temporary folder).
    static let supportDirectory = ProcessInfo.processInfo.environment["SYNTRX_SUPPORT_DIR"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        ?? FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/SYNTRX Controller", isDirectory: true)
}
