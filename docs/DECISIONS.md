# Decisions

- **Native helper instead of Max `midiout`.** In Live, a Max for Live device's `midiout`/`noteout` only reach the
  track's MIDI output; they cannot address a CoreMIDI port by name. Sending exclusively to the SYNTRX port therefore
  needs a CoreMIDI client: `syntrx-midi`, spawned by Node for Max.
- **The flywheel clock lives in the helper.** Beat events from Max arrive through Node with ms-level jitter and are
  sometimes late. The helper schedules pulses itself with CoreMIDI timestamps and treats beats as phase corrections
  only (≤ 0.5 ms per beat).
- **Clock is off by default.** Live's own MIDI Sync output is the recommended clock. Device mode exists for setups where
  that isn't wanted, and is guarded against duplicates (per-port lock plus a foreign-clock check through the THRU echo).
- **THRU echo = "reached the loop", never "synth online".** The SYNTRX II cannot transmit, so no stronger confirmation
  exists.
- **Program Change, Bank Select and SysEx are filtered out of track MIDI**, based on what the firmware does
  (docs/SYNTRX_MIDI.md).
