# SYNTRX II Controller (Max for Live)

A Max for Live **MIDI Effect** that plays the Erica Synths SYNTRX II from Ableton Live. It sends only to the CoreMIDI port
you choose (here the DOREMiDi USB-MIDI cable) through a small Swift helper. It has notes and a computer-keyboard mode,
velocity, pitch bend, mod wheel, joystick X/Y CCs, experimental Start/Continue/Stop with a test mode, a MIDI clock that
follows Live, and a NOT CONNECTED overlay.

**Status:** work in progress. The usable code is on branch `connection-status` (`main` is an empty commit). Installed to
Live's User Library, not yet opened in Live; transport is unverified on hardware.

## Build and install

    ./scripts/test.sh       # helper build, unit + virtual-port tests, node tests, patcher checks
    ./scripts/install.sh    # copies into User Library/Presets/MIDI Effects/Max MIDI Effect/SYNTRX II Controller

Delete a loaded device in Live and drag it in again after installing.

## Requirements

- macOS, Ableton Live with Max for Live, Xcode command line tools (`swiftc`), Python 3, Node.
- Erica Synths SYNTRX II on a USB-MIDI interface; CLKS = MIDI for clock/transport.

Read `docs/SYNTRX_MIDI.md` first: it separates documented, firmware-derived and hardware-tested facts.
