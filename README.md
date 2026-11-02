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
| `device/syntrx_joystick.js` | The 3D joystick (`jsui`): drawn after the hardware (black bezel with four screws, recessed bowl, chrome pivot, black grip); drag to move, Shift = fine, double-click = center. It drives the automatable `Joystick X/Y` number boxes, which redraw it on automation. Repaints only on change; the housing is cached at 2x per size |
| `device/syntrx_strip.js` | SYNC strip readout (`jsui`, device and PERF window): RUN lamp colour, bar.beat, unit-state word in the shared colour language (red = playing, green = confirmed / SYNC on, amber = pending, hollow outline = assumed; the SYNTRX can't reply, so RUNNING/STOPPED are always hollow). Repaints only on change |
| `device/syntrx_sync.js` | SYNC column: the BPM box is Live's tempo (two-way while **SYNC BPM** is on); **SYNC RUN** sends Start/Continue/Stop with Live's play/stop (off by default: Clock = Device or Live's port Sync already do); **RESYNC** sends Stop + Start on Live's next bar (Stop at once while stopped). Both transport features are EXPERIMENTAL like the START/STOP buttons |
| `device/syntrx_keys.js` | **KEYS**: Shift + Enter (or the KEYS button) turns the computer keyboard into a note keyboard with Live's layout (A W S E D F T G Y H U J K O L P ; '), Z / X octave; a note lasts as long as its key is held. Typed keys reach the device only while it has focus |
| `device/syntrx_link.js` | **Link overlay** (click-through jsui on top): greys the panel and shows NOT CONNECTED while the SYNTRX II is unreachable. Reads node's link file (`/private/tmp/syntrx-controller/link-<instance>.json`), falls back to `[midiinfo]` port presence (DOREMiDi / SYNTRX II) when node is silent |
| `device/lib/link_monitor.js`, `link_file.js` | Node side of the link state: Active Sensing probe every 2 s, connected = its THRU echo within 5 s; no echo input → port presence, vetoed by a MIDI Identity assignment to another synth |
| `device/lib/` | Device logic (`device.js`), helper client, track-MIDI filter, transport test log, constants (`config.js`) |
| `device/build_device.py` | Generates the patcher and `SYNTRX II Controller.amxd`. **Edit this, never the patcher**. Also builds the PERF window (a subpatcher), the COMPACT/WIDE layout messages and the Push banks |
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
4. **PERF** opens a floating window with a big joystick, the BPM, the SYNC strip, transport and KEYS; it reopens with
   the set. **COMPACT** shrinks the device to 800 px (DIAGNOSTICS hidden, bigger joystick); Live does not save device
   widths, so the stored setting is re-applied on load (the device may show at full width for a moment first).
5. Push / Move: bank **Perform** (Joystick X/Y, Mod, Bend, Velocity) and bank **Transport** (Start, Continue, Stop,
   Clock Mode, Clock Start/Stop, Sync BPM, Sync Run, Resync). Transport is still EXPERIMENTAL.
