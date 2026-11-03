# CLAUDE.md — SyntrxController

Coding guidelines: @~/private-projects/claude-infra/global/guidelines/max-for-live.md, @~/private-projects/claude-infra/global/guidelines/hardware.md, @~/private-projects/claude-infra/global/guidelines/swift.md

Max for Live **MIDI Effect** that plays the Erica Synths SYNTRX II from Live through one chosen CoreMIDI port (DOREMiDi),
using a Swift CoreMIDI helper (`syntrx-midi`) because M4L cannot target a CoreMIDI port. Notes, keyboard, joystick CCs,
experimental transport and a flywheel MIDI clock following Live. Stack: Max for Live (Node for Max, jsui), Python generator, Swift helper.

Team rules (clean code, structure, token efficiency, git workflow) come from the global `CLAUDE.md`; this file only adds
what is specific to this project.

## Branches

`main` is an empty initial commit and lags far behind. Most advanced and INSTALLED: `connection-status` (4b5c272; worktree
`.claude/worktrees/m4l-controller`). Also `feature/m4l-controller` (a387e93). Unmerged, no remote.

## Commands (quiet variants — always use these)

| Task | Command |
|---|---|
| Build the helper | `./scripts/build.sh >/dev/null` |
| All checks | `./scripts/test.sh 2>&1 \| tail -n 40` |
| Build + install into Live's User Library | `./scripts/install.sh` |

`LIVE_USER_LIBRARY=<path>` overrides the install location.

## Architecture (one line)

`device/build_device.py` generates the patcher; `device/syntrx_node.js` (wiring only) uses `device/lib/` and a Swift helper (JSON lines on stdio) that owns the port, THRU echo check, flywheel clock and per-port clock lock.

## Where things live

```
device/   build_device.py, syntrx_{node,joystick,strip,sync,keys,link}.js, lib/, SYNTRX II Controller.amxd (generated)
helper/   Sources/*.swift (syntrx-midi)
scripts/  build.sh, test.sh, install.sh
tests/    helper/, integration/ (virtual ports), node/, device/test_patcher.py
docs/     SYNTRX_MIDI.md (documented / firmware-derived / hardware-tested), DECISIONS.md
```

## Conventions specific to this project

- Edit `device/build_device.py`, never the patcher. Inlet/outlet counts are checked against Max's help patchers.
- Never send SysEx, Program Change or Bank Select: the firmware loads patches on PC and re-dispatches the previous message on F7.
- UI wording: "MIDI Port Connected", never "SYNTRX Online" (the synth has no MIDI out). Transport stays labelled EXPERIMENTAL until hardware verdicts exist.
- Swift via `swiftc` (SwiftPM is broken on this machine); don't GUI-drive Live or Max.

## Workflow

- Decisions: `docs/DECISIONS.md`. Plan: `docs/PLAN.md` once created by /plan-project.

## Gotchas

- Panels must be last in `boxes` (Max draws the first box on top).
- Unfrozen .amxd: `syntrx_node.js`, `lib/`, `bin/syntrx-midi` must stay next to it. Delete the loaded device in Live and re-drag after installing.
- Installed but not yet opened in Live; transport (FA/FB/FC) and the Active Sensing connection probe are unverified on hardware (cable was on D-THING).
- Firmware: FA/FC only act when CLKS = MIDI; 6 clocks = 1 step.
