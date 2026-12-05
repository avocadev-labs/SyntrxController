# SYNTRX II Controller

A Max for Live MIDI Effect that plays the Erica Synths SYNTRX II from Ableton Live, sending only to one chosen CoreMIDI
port (default `DOREMiDi`). Max for Live can't address a CoreMIDI port by name, so a Swift helper (`syntrx-midi`),
spawned by Node for Max, owns the port. It also runs the THRU echo check, the flywheel MIDI clock and the per-port clock lock.

Read `docs/SYNTRX_MIDI.md` before touching MIDI output: it marks every fact as documented, firmware-derived or
hardware-tested. Decisions and their reasons are in `docs/DECISIONS.md`. Feature details are in `README.md`.

## Branches

`main` is an empty initial commit. All the code is on `connection-status`, which contains `feature/m4l-controller`.

## Commands

| Task | Command |
|---|---|
| Install (requirements) | macOS, Xcode command-line tools (`swiftc`), Python 3, Node 22 (CI version) |
| Build the helper | `./scripts/build.sh >/dev/null` → `device/bin/syntrx-midi` |
| Generate the device | `(cd device && python3 build_device.py >/dev/null)` |
| All checks (CI runs this) | `./scripts/test.sh 2>&1 \| tail -n 40` |
| Node tests only | `node --test tests/node/*.test.js 2>&1 \| grep -E "^ℹ (pass\|fail)\|✖"` |
| Patcher tests only | `python3 tests/device/test_patcher.py 2>&1 \| tail -1` |
| Build and install into Live | `./scripts/install.sh` (`LIVE_USER_LIBRARY=<path>` overrides the User Library) |
| Run | No CLI: install, then drop the device on a MIDI track in Live |

`test.sh` stops at the first failure (`set -e`) and prints only summaries. CI (`.github/workflows/ci.yml`) runs it on
`macos-15` for pushes to `main` and for every PR.

## Structure

```
helper/Sources/   Swift helper: JSON lines on stdin/stdout (Protocol.swift), constants in Config.swift
device/           syntrx_node.js = Node for Max entry (wiring only); lib/ = Node logic, constants in lib/config.js
                  syntrx_{joystick,strip,sync,keys,link}.js = Max js/jsui UI scripts
                  build_device.py generates the .maxpat (gitignored) and "SYNTRX II Controller.amxd" (committed)
scripts/          build.sh, test.sh, install.sh
tests/            helper/ (Swift unit), integration/ (virtual CoreMIDI ports), node/ (node:test), device/ (patcher)
docs/             SYNTRX_MIDI.md, DECISIONS.md
```

## Conventions

- **Edit `device/build_device.py`, never the patcher.** Regenerate and commit the `.amxd`. Panels stay last in `boxes`
  (Max draws the first box on top). `test_patcher.py` checks inlet/outlet counts and layout geometry.
- **Never send SysEx, Program Change or Bank Select.** The firmware loads a patch on PC and re-dispatches the previous
  message on F7. Track MIDI filters them out.
- **UI wording:** "MIDI Port Connected", never "SYNTRX Online". The synth has no MIDI out; a THRU echo means only that
  the message reached the loop. Transport (FA/FB/FC) stays labelled EXPERIMENTAL until it has been tested on hardware.
- **Max js/jsui scripts are ES5** (`var`, no arrow functions). Node code under `device/lib/` is CommonJS with injected
  dependencies (`outlet`, `helper`, `clock`) so tests can fake them.
- **Tunable constants live in one place:** `device/lib/config.js` (frozen) for Node, `enum Config` for Swift. Swift
  times are in nanoseconds.
- **Warnings are errors:** `swiftc -warnings-as-errors`, `python3 -W error`, `node --check`.
- **Build Swift with `swiftc`**, not SwiftPM, which is broken on this machine's command-line tools.
- Every file opens with a comment saying what it is for. Swift uses `///` doc comments; JS classes use JSDoc.
- The `.amxd` is unfrozen: `syntrx_node.js`, `lib/` and `bin/syntrx-midi` must sit next to it. Never write runtime files
  into the device folder (Live hot-restarts the device); runtime state goes to `/private/tmp/syntrx-controller/`.
- Don't drive Live or Max with GUI automation while the user is working in Live.
