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
- **Link state reaches the panel through a file, not only Node outlets.** Node -> patch outlet messages were unreliable
  in Live, so node rewrites `/private/tmp/syntrx-controller/link-<instance>.json` every probe and the overlay jsui polls
  it (Max js `File`); the direct `link` outlet is a bonus. `/private/tmp` because Max js cannot read `$HOME`, and the
  device folder is off limits (Live hot-restarts devices when files there change).
- **Presence probe = Active Sensing (FE).** The firmware's realtime handler only acts on F8/FA/FB/FC; FE is not SysEx
  (F7 re-dispatches the previous message) and, unlike a spare CC, Live does not record or map it when the THRU echo
  re-enters Live. Any THRU echo counts, not only the probe's.
