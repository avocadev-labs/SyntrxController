# SYNTRX II Controller

Max for Live MIDI effect + Swift CoreMIDI helper for the Erica Synths SYNTRX II. See README.md (layout, commands)
and docs/SYNTRX_MIDI.md (what is documented / firmware-derived / hardware-tested).

## Commands
| Task | Command |
|---|---|
| Build helper | `./scripts/build.sh` |
| All checks | `./scripts/test.sh` |
| Install into Live | `./scripts/install.sh` |

## Rules
- The patcher is generated: edit `device/build_device.py`. Panels must stay last in `boxes` (Max draws the first box on
  top). Object inlet/outlet counts are checked against Max's own help patchers in `tests/device/test_patcher.py`.
- Never add SysEx, Program Change or Bank Select output: the firmware re-dispatches the previous message on F7 and
  loads patches on PC (docs/SYNTRX_MIDI.md).
- UI wording: "MIDI Port Connected", never "SYNTRX Online" (the synth has no MIDI out).
- Transport (FA/FB/FC) stays labelled EXPERIMENTAL until hardware verdicts are recorded.
- Don't drive Live or Max with GUI automation while the user is working in Live.
- SwiftPM is broken on this machine's command-line tools: build with `swiftc` (scripts/build.sh).
