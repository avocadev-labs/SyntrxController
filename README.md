# SYNTRX II Controller

A Max for Live **MIDI Effect** that plays the Erica Synths **SYNTRX II** from Ableton Live. It sends only to the one
CoreMIDI port you choose (here the DOREMiDi USB-MIDI cable). It has notes and a virtual keyboard, velocity, pitch bend,
mod wheel, the joystick X/Y CCs, experimental Start/Continue/Stop buttons with a test mode, and a MIDI clock that
follows Live.

Read `docs/SYNTRX_MIDI.md` first. It separates what the manual documents, what the firmware code shows, and what has
actually been tested on the hardware.

## Layout

| Path | What |
|---|---|
| `helper/Sources/` | `syntrx-midi`, a Swift CoreMIDI bridge (JSON lines over stdin/stdout). It owns the port, validates every message, and runs the THRU echo check, the flywheel clock and the per-port clock lock |
| `device/syntrx_node.js` | Node for Max entry point (wiring only) |
| `device/syntrx_joystick.js` | The 3D joystick (`jsui`): drawn after the hardware (black bezel with four screws, recessed bowl, chrome pivot, black grip); drag to move, Shift = fine, double-click = center. It drives the automatable `Joystick X/Y` number boxes, which redraw it on automation |
| `device/lib/` | Device logic (`device.js`), helper client, track-MIDI filter, transport test log, constants (`config.js`) |
| `device/build_device.py` | Generates the patcher and `SYNTRX II Controller.amxd`. **Edit this, never the patcher** |
| `tests/` | Helper unit tests, a virtual-port integration test, Node tests, patcher structure tests |
| `docs/` | MIDI reference (`SYNTRX_MIDI.md`) and decisions (`DECISIONS.md`) |

## Commands

| Task | Command |
|---|---|
| Build the helper | `./scripts/build.sh` |
| All checks (CI runs this) | `./scripts/test.sh` |
| Build and install into Live's User Library | `./scripts/install.sh` |

The device installs into `User Library/Presets/MIDI Effects/Max MIDI Effect/SYNTRX II Controller/`. The `.amxd` is
unfrozen, so `syntrx_node.js`, `lib/` and `bin/syntrx-midi` must stay next to it.

## Using it

1. Drop it on a MIDI track. OUTPUT shows the port; it defaults to `DOREMiDi`, and SCAN rescans.
2. Set CH to match the synth's **M-CH** setting (0 = OMNI also works). Set CC X / CC Y to match the synth's settings
   (defaults 70/71).
3. Status reads **MIDI Port Connected** when the port exists. HW shows the THRU echo, the closest thing to a hardware
   confirmation this synth allows.
