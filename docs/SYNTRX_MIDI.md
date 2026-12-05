# SYNTRX II MIDI reference for this device

Three evidence levels are kept strictly apart:

- **DOCUMENTED**: stated in the official manual (`Syntrx_II_manual_web_3_05_23.pdf`, pp. 17, 24–26).
- **FIRMWARE**: found in the v1.05 control-MCU code by static analysis
  (`~/Documents/Research/syntrx2-firmware-re/MIDI_RX_ANALYSIS.md`). It shows what the code does. It is **not** a hardware test.
- **HW-TESTED**: observed on the real unit. Only what is listed under "Hardware results" counts.

## Physical connection

| Fact | Level |
|---|---|
| Ports are a DIN5 MIDI IN and a MIDI THRU. There is **no MIDI OUT and no USB MIDI** (p. 1 spec) | DOCUMENTED |
| The firmware never transmits on the MIDI UART, so THRU is a hardware buffer and the synth can never reply | FIRMWARE |
| On this studio's setup, the SYNTRX is on a **DOREMiDi** USB-MIDI cable (USB 1A86:752D). Cable OUT goes to SYNTRX IN, and SYNTRX THRU goes back to the cable IN | HW-TESTED 2026-11-02 |
| A C3 test note sent from the Mac sounded on the synth | HW-TESTED 2026-11-02 (user heard it) |
| Every message sent comes back on the cable IN in about 3 ms (THRU echo) | HW-TESTED 2026-11-02 |

What the THRU echo means: the bytes reached the loop through the SYNTRX's MIDI jacks. It does **not** prove the synth acted
on them, and it can't tell the THRU apart from a cable plugged straight into itself. That is why the device says
**"MIDI Port Connected"** and never "SYNTRX Online".

## Messages the device sends

| Control | Message | Level |
|---|---|---|
| Keyboard / track notes | Note On `9n kk vv`, Note Off `8n kk 00`. The synth is monophonic with high-note priority (p. 24) | DOCUMENTED |
| Velocity | The note's velocity. Sent to VCF cutoff with depth set by VELC (p. 24/26) | DOCUMENTED |
| Pitch Bend | `En ll mm`, 14-bit. Range is set by M-PB, 0–12 semitones (p. 26) | DOCUMENTED |
| Mod Wheel | CC 1 → VCF cutoff (p. 24) | DOCUMENTED |
| Joystick X | CC set by "CC X", **default 70** (p. 26). Added to the joystick X CV, matrix row 16 | DOCUMENTED |
| Joystick Y | CC set by "CC Y", **default 71** (p. 26). Added to the joystick Y CV, matrix row 15 | DOCUMENTED |
| Channel | M-CH: 1–16, or 0 = OMNI (p. 26) | DOCUMENTED |
| Notes Off button | A Note Off for every held note (the helper tracks them) | uses DOCUMENTED messages only |

## Never sent

| Message | Why | Level |
|---|---|---|
| **SysEx** (any) | The parser drops SysEx, but on `F7` it reports "complete" and **re-dispatches the previous message**, for example a duplicate note or clock. Also, firmware update runs over SysEx | FIRMWARE |
| **Program Change** | Loads a stored patch (`prog + bank*128`), which replaces the current sound | FIRMWARE |
| **Bank Select CC 0/32** | Selects the bank for the Program Change patch load | FIRMWARE |

The device has no way to send any of these. The helper's protocol has no SysEx or Program Change command. Track MIDI
from clips is filtered: Program Change, CC 0/32, SysEx, aftertouch and realtime are all dropped.

Also found in the firmware but not used by the device: CC 123 = all notes off (FIRMWARE, not in the manual).

## Transport (START / CONTINUE / STOP): EXPERIMENTAL

The manual only mentions MIDI clock (CLKS/CLKD). Start, Continue and Stop are not documented.

| Message | What the firmware does | Level |
|---|---|---|
| `FA` Start | Only when CLKS = MIDI. Sets the current step to the last step, so the next clock wraps to step 1, then plays | FIRMWARE |
| `FB` Continue | Sets the play request. **Not gated by CLKS**: it may resume the sequencer even on the internal clock | FIRMWARE |
| `FC` Stop | Only when CLKS = MIDI. Stops playback and the MIDI gate, and keeps the current step | FIRMWARE |
| `F2` Song Position | Ignored | FIRMWARE |
| Unknown flag at seq `+0x42` | When it is 1, clock, Start and Stop are all ignored. Its UI meaning is unknown | FIRMWARE |

**Hardware results:** none yet. Test it with the device's TEST MODE:

1. On the SYNTRX, set **CLKS = MIDI**. Enter the sequencer with SHIFT + GATE/SEQ and program a few steps.
2. In the device, choose **CLOCK: Device** and turn **TEST MODE** on.
3. Start Live's transport (clock runs). Press **STOP**: does the sequencer stop? Press **RESPONDED** or **NO RESPONSE**.
4. Press **CONTINUE** and record the result, then **START** (it should restart from step 1).
5. Repeat CONTINUE with **CLKS = INT** to check the "not gated" finding.

Each command and each verdict is appended to `~/Library/Application Support/SYNTRX Controller/transport-tests.jsonl`.
The latest verdicts are in `transport-verdicts.json` and shown in the device (`FA … · FB … · FC …`).

## Clock

### SYNTRX II settings (manual p. 26; global configuration via SHIFT + < PATCH)

- **CLKS: sequencer clock source.** `INT` = internal clock (BPM set with SHIFT + Y encoder). `MIDI` = MIDI clock.
- **CLKD: MIDI clock division.** Options `1`, `/2`, `/4`, `/8`.
  - FIRMWARE: the sequencer advances one step every **6 clock pulses**, divided by CLKD. At `1` a step is a 16th note at
    Live's tempo. `/2` gives 8ths, `/4` quarters and `/8` half notes.
  - FIRMWARE: MIDI clock only moves the sequencer when CLKS = MIDI.

### Clock modes in the device (default: Off)

| Mode | Who sends clock | Use when |
|---|---|---|
| **Off** | Nobody (the device sends no clock) | Notes and CCs only |
| **Live Sync** | **Live itself**: Preferences › Link, Tempo & MIDI › MIDI Ports › Output *DOREMiDi* › **Sync = On**. The device sends none | Recommended. Live's own clock is sample-accurate |
| **Device** | This device, at 24 ppqn from Live's tempo while Live plays, with Start (`FA`) on play and Stop (`FC`) on stop if START/STOP is on | Live's port sync is busy or not wanted |

Live is always the clock master: the device clock follows Live's transport and tempo and never runs on its own.

How duplicate clock streams are prevented:
1. Only one mode can be active per device.
2. In Device mode, a per-port lock file allows only **one** SYNTRX Controller instance (on any track) to clock a port.
   The second instance shows "blocked: another SYNTRX Controller owns clock on this port".
3. Through the THRU loop the helper counts clock pulses that reach the synth. If more arrive than the device sent
   (for example Live's Sync is also on for this port), the device clock **refuses to start, or stops**, and reports
   "another clock reaches this port". In Live Sync mode the same counter shows "external clock seen". This check needs
   the THRU loop. Without it, make sure Live's Sync for the port is off before using Device mode.

How the Device clock works: Live sends one quarter-note event (transport-locked `metro 4n`) plus the tempo. The helper
runs a flywheel. It schedules 24 pulses per beat a beat ahead, with CoreMIDI host timestamps, and only nudges the phase
by at most 0.5 ms per beat event. Late or missing beat events from Max therefore don't disturb the clock.

- Measured on virtual ports: deviation ≤ 0.03 ms on time, and ≤ 0.5 ms with a deliberately late and a missing beat.
- There is a constant 5 ms send-ahead latency. Compensate with the track delay if needed.

## Live setup notes

- Put the device on a MIDI track. With **TRACK MIDI** on, clip notes, CCs and bend from that track are forwarded to the
  SYNTRX port, remapped to the device channel and filtered as above.
- **PASS THRU** (default off) also passes the track MIDI to the device output. Leave it off if the track's MIDI To is
  the same port, or notes would be sent twice.
- In Live's MIDI preferences, keep **Track** and **Remote** inputs **off** for the DOREMiDi *input*. The THRU loop
  echoes everything sent back into the Mac, and with those inputs on Live would receive its own messages, or its own
  clock if Sync input is on.
