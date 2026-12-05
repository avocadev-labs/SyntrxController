#!/usr/bin/env python3
"""Generates 'SYNTRX II Controller.maxpat' and wraps it as 'SYNTRX II Controller.amxd' (Max MIDI Effect).

Container: 'ampf' u32(4) 'mmmm' 'meta' u32(4) u32(0) 'ptch' u32(len) <patcher JSON> (unfrozen; syntrx_node.js,
lib/ and bin/syntrx-midi must sit next to the .amxd). Edit this script, never the generated patcher.

Presentation 1000x169 (SYNTRX II panel language: near-black, white legends, red pin accent):
MIDI (port/channel/CCs, PERF, COMPACT) | JOYSTICK + MOD/BEND | TRANSPORT (experimental) + CLOCK | DIAGNOSTICS |
SYNC strip + KEYS, keyboard underneath, and a click-through overlay on top that greys the panel while the SYNTRX II is
not reachable. COMPACT (800 px) hides DIAGNOSTICS and enlarges the joystick; PERF opens a floating window (subpatcher).
Push banks are written into the patcher's parameter table. tests/device/test_patcher.py checks both views' geometry.
"""
import json
import os
import struct

HERE = os.path.dirname(os.path.abspath(__file__))
NAME = "SYNTRX II Controller"
W, H = 1000, 169
COMPACT_W = 800        # COMPACT view: DIAGNOSTICS hidden, a bigger joystick, SYNC still at the right edge
FONT_BUMP = 2          # every label and control two points above its design size, for legibility in Live
MIN_TEXT = 8.5         # readability floor (effective px): nothing smaller, in the device or the PERF window
STATE_TEXT = 12        # state words (port status, unit state) are at least this big
MIN_KEY_H = 16         # buttons and toggles are at least this tall
BG = [0.09, 0.09, 0.09, 1.0]
SECTION = [0.13, 0.13, 0.13, 1.0]
OUTLINE = [0.32, 0.32, 0.32, 1.0]
WHITE = [0.95, 0.95, 0.95, 1.0]
GRAY = [0.62, 0.62, 0.62, 1.0]
DIM = [0.22, 0.22, 0.22, 1.0]
RED = [0.85, 0.15, 0.12, 1.0]         # shared colour language (syntrx_strip.js): red = playing / sent,
GREEN = [0.2, 0.72, 0.33, 1.0]        # green = confirmed / SYNC on, amber = pending, grey = off,
AMBER = [0.95, 0.62, 0.1, 1.0]        # hollow outline = assumed (the SYNTRX II can never confirm)
FONT = "Ableton Sans Medium"
FONT_BOLD = "Ableton Sans Bold"

boxes, lines = [], []
_count = [0]
compact_rects = {}     # box id -> presentation rect in the COMPACT view (boxes not listed keep their WIDE rect)
compact_hidden = []    # box ids hidden in the COMPACT view


def compact(bid, rect):
    """Records where box `bid` goes in the COMPACT view; returns the id."""
    compact_rects[bid] = list(rect)
    return bid


def box(maxclass, rect, text=None, pres=None, **attrs):
    """Adds a box; `pres` puts it in presentation mode at that rect. Returns the box id."""
    _count[0] += 1
    bid = f"obj-{_count[0]}"
    b = {"id": bid, "maxclass": maxclass, "patching_rect": list(rect)}
    if text is not None:
        b["text"] = text
    if pres:
        b["presentation"] = 1
        b["presentation_rect"] = list(pres)
    if "fontsize" in attrs:
        attrs["fontsize"] += FONT_BUMP
    b.update(attrs)
    boxes.append({"box": b})
    return bid


def line(src, dst, outlet=0, inlet=0):
    lines.append({"patchline": {"source": [src, outlet], "destination": [dst, inlet]}})


def obj(text, x, y, inlets, outlets, outlettype=None, w=None):
    return box("newobj", [x, y, w or max(40, 7 * len(text)), 22], text, numinlets=inlets, numoutlets=outlets,
               outlettype=outlettype if outlettype is not None else [""] * outlets)


def msg(text, x, y):
    return box("message", [x, y, max(30, 7 * len(text)), 22], text, numinlets=2, numoutlets=1, outlettype=[""])


def at(pres):
    """Patching rect for a presentation object: same layout, moved below the logic area."""
    return [pres[0], pres[1] + 700, pres[2], pres[3]]


def script_name(name):
    """A scripting name (varname) without spaces, so thispatcher "script sendbox" messages can address it."""
    return "".join(name.split())


def param(longname, shortname, ptype, automatable, **extra):
    """parameter_invisible: 0 = automated and stored, 1 = stored only."""
    v = {"parameter_longname": longname, "parameter_shortname": shortname, "parameter_type": ptype,
         "parameter_invisible": 0 if automatable else 1}
    v.update(extra)
    return {"valueof": v}


def text(content, pres, size=8.5, color=GRAY, bold=False, **attrs):
    size = max(size, MIN_TEXT - FONT_BUMP)
    pres = [pres[0], pres[1], pres[2], max(pres[3], size + FONT_BUMP + 3)]
    return box("comment", at(pres), content, pres=pres, fontsize=size, fontname=FONT_BOLD if bold else FONT,
               textcolor=color, numinlets=1, numoutlets=0, **attrs)


def panel(pres, color, border=0, radius=0):
    return box("panel", at(pres), pres=pres, bgcolor=color, border=border, bordercolor=OUTLINE, rounded=radius,
               numinlets=1, numoutlets=0, background=1)


def number(pres, longname, shortname, lo, hi, initial, automatable):
    return box("live.numbox", at(pres), pres=pres, varname=script_name(shortname), parameter_enable=1, numinlets=1, numoutlets=2,
               outlettype=["", "float"], fontsize=9, textcolor=WHITE, activebgcolor=DIM, bordercolor=OUTLINE,
               saved_attribute_attributes=param(longname, shortname, 1, automatable, parameter_mmin=lo, parameter_mmax=hi,
                                                parameter_initial_enable=1, parameter_initial=[initial], parameter_unitstyle=0))


def dial(pres, longname, shortname, initial=0):
    return box("live.dial", at(pres), pres=pres, varname=script_name(shortname), parameter_enable=1, numinlets=1, numoutlets=2,
               outlettype=["", "float"], showname=1, shownumber=1, fontsize=9, textcolor=WHITE,
               activedialcolor=WHITE, dialcolor=DIM, activeneedlecolor=RED, needlecolor=RED, panelcolor=SECTION,
               saved_attribute_attributes=param(longname, shortname, 1, True, parameter_mmin=0, parameter_mmax=127,
                                                parameter_initial_enable=1, parameter_initial=[initial], parameter_unitstyle=0))


def hslider(pres, longname, shortname, lo, hi, initial):
    return box("live.slider", at(pres), pres=pres, varname=script_name(shortname), parameter_enable=1, numinlets=1, numoutlets=2,
               outlettype=["", "float"], orientation=1, showname=0, shownumber=1, fontsize=8, textcolor=WHITE,
               activeslidercolor=WHITE, slidercolor=DIM, tribordercolor=OUTLINE,
               saved_attribute_attributes=param(longname, shortname, 1, True, parameter_mmin=lo, parameter_mmax=hi,
                                                parameter_initial_enable=1, parameter_initial=[initial], parameter_unitstyle=0))


def button(pres, label, longname, size=9, on=RED, automatable=False):
    return box("live.text", at(pres), pres=pres, varname=longname.replace(" ", ""), parameter_enable=1, mode=0,
               text=label, texton=label, fontsize=size, fontname=FONT_BOLD, numinlets=1, numoutlets=2, outlettype=["", ""],
               bgcolor=SECTION, bgoncolor=on, activebgcolor=SECTION, activebgoncolor=on, bordercolor=GRAY,
               textcolor=WHITE, textoncolor=WHITE, activetextcolor=WHITE, activetextoncolor=WHITE,
               saved_attribute_attributes=param(longname, label, 2, automatable, parameter_enum=["off", "on"]))


def toggle(pres, label, longname, initial, automatable=False, on=WHITE):
    return box("live.text", at(pres), pres=pres, varname=longname.replace(" ", ""), parameter_enable=1, mode=1,
               text=label, texton=label, fontsize=8, fontname=FONT, numinlets=1, numoutlets=2, outlettype=["", ""],
               bgcolor=SECTION, bgoncolor=on, activebgcolor=SECTION, activebgoncolor=on, bordercolor=GRAY,
               textcolor=GRAY, textoncolor=BG[:3] + [1.0], activetextcolor=GRAY, activetextoncolor=BG[:3] + [1.0],
               saved_attribute_attributes=param(longname, label, 2, automatable, parameter_enum=["off", "on"],
                                                parameter_initial_enable=1, parameter_initial=[initial]))


def menu(pres, items, longname, shortname, initial, automatable=False):
    return box("live.menu", at(pres), pres=pres, varname=script_name(shortname), parameter_enable=1, numinlets=1, numoutlets=3,
               outlettype=["", "", "float"], fontsize=8.5, textcolor=WHITE, bgcolor=SECTION, activebgcolor=SECTION,
               bordercolor=OUTLINE, saved_attribute_attributes=param(longname, shortname, 2, automatable, parameter_enum=items,
                                                                    parameter_initial_enable=1, parameter_initial=[initial]))


# ============================== presentation ==============================
# --- section A: MIDI connection
text("SYNTRX II", [10, 4, 120, 20], size=15, color=WHITE, bold=True)
panel([152, 10, 8, 8], RED, radius=4)                                   # red matrix pin
t_perf = toggle([10, 25, 52, 16], "PERF", "Perf Window", 0)            # floating PERF window (subpatcher below)
t_compact = toggle([66, 25, 70, 16], "COMPACT", "Compact View", 0)      # 800 px view without DIAGNOSTICS
text("OUT", [10, 46, 26, 13], size=8)
port_menu = box("umenu", at([36, 44, 98, 18]), pres=[36, 44, 98, 18], varname="PortMenu", numinlets=1, numoutlets=3,
                outlettype=["int", "", ""], fontsize=9, fontname=FONT, items=[], textcolor=WHITE,
                bgfillcolor_type="color", bgfillcolor_color=SECTION, arrowcolor=GRAY)
b_refresh = button([138, 44, 34, 18], "SCAN", "Refresh Ports", size=8, on=GRAY)
status_txt = text("MIDI port: starting…", [10, 64, 164, 15], size=STATE_TEXT - FONT_BUMP, color=WHITE, bold=True)
text("CH", [10, 84, 20, 12], size=8)
n_channel = number([30, 82, 36, 16], "MIDI Channel", "Channel", 1, 16, 1, automatable=False)
text("VEL", [84, 84, 22, 12], size=8)
n_velocity = number([106, 82, 36, 16], "Velocity", "Velocity", 1, 127, 100, automatable=True)
text("CC X", [10, 103, 26, 12], size=8)
n_ccx = number([36, 101, 36, 16], "Joystick X CC", "CC X", 0, 127, 70, automatable=False)
text("CC Y", [84, 103, 26, 12], size=8)
n_ccy = number([110, 101, 36, 16], "Joystick Y CC", "CC Y", 0, 127, 71, automatable=False)
t_track = toggle([10, 120, 78, 16], "TRACK MIDI", "Track MIDI", 1)
t_thru = toggle([94, 120, 78, 16], "PASS THRU", "Pass Thru", 0)
b_test = button([10, 139, 78, 18], "TEST NOTE", "Test Note")
b_off = button([94, 139, 78, 18], "NOTES OFF", "Notes Off")

# --- section B: joystick + mod/bend (documented, manual p. 24/26)
text("JOYSTICK · MODULATION", [186, 6, 180, 12], size=8, color=WHITE, bold=True)
joystick = compact(box("jsui", at([186, 20, 104, 82]), pres=[186, 20, 104, 82], filename="syntrx_joystick.js",
                       numinlets=1, numoutlets=2, outlettype=["", ""], border=0), [186, 20, 140, 134])
compact(text("JOY X", [296, 26, 34, 12], size=8), [332, 26, 34, 12])
d_joyx = compact(number([330, 24, 36, 16], "Joystick X", "JOY X", 0, 127, 0, automatable=True), [366, 24, 36, 16])
compact(text("JOY Y", [296, 46, 34, 12], size=8), [332, 46, 34, 12])
d_joyy = compact(number([330, 44, 36, 16], "Joystick Y", "JOY Y", 0, 127, 0, automatable=True), [366, 44, 36, 16])
compact(text("SHIFT = FINE\nDBL-CLICK = MID", [296, 66, 74, 24], size=6.5), [332, 66, 74, 24])
compact(text("MOD", [186, 103, 28, 12], size=8), [332, 94, 28, 12])
s_mod = compact(hslider([214, 103, 150, 14], "Mod Wheel", "Mod", 0, 127, 0), [332, 108, 74, 14])
compact(text("BEND", [186, 119, 28, 12], size=8), [332, 126, 28, 12])
s_bend = compact(hslider([214, 119, 150, 14], "Pitch Bend", "Bend", -8192, 8191, 0), [332, 140, 74, 14])

# --- section C: transport (experimental) + clock
section_c = len(boxes)
text("TRANSPORT", [382, 6, 70, 12], size=8, color=WHITE, bold=True)
text("EXPERIMENTAL", [454, 6, 140, 12], size=7.5, color=RED, bold=True)
b_start = button([382, 20, 66, 30], "START", "Start", size=11, automatable=True)
b_cont = button([452, 20, 66, 30], "CONTINUE", "Continue", size=10, automatable=True)
b_stop = button([522, 20, 66, 30], "STOP", "Stop", size=11, automatable=True)
t_testmode = toggle([382, 53, 66, 16], "TEST MODE", "Test Mode", 0)
b_yes = button([452, 53, 66, 16], "RESPONDED", "Responded", size=7.5, on=WHITE)
b_no = button([522, 53, 66, 16], "NO RESPONSE", "No Response", size=7.5, on=WHITE)
verdict_txt = text("FA untested · FB untested · FC untested", [382, 71, 210, 12], size=7)
text("CLOCK", [382, 89, 34, 12], size=8, color=WHITE, bold=True)
m_clock = menu([418, 87, 82, 16], ["Off", "Live Sync", "Device"], "Clock Mode", "Clock", 0, automatable=True)
t_clockss = toggle([506, 87, 82, 16], "START/STOP", "Clock Start Stop", 1, automatable=True)
clock_txt = text("Clock: OFF", [382, 105, 210, 28], size=8)

# --- section D: diagnostics
section_d = len(boxes)
text("DIAGNOSTICS", [606, 6, 120, 12], size=8, color=WHITE, bold=True)
diag_rows = {}
for i, (key, label) in enumerate([("out", "OUT"), ("ch", "CH"), ("msg", "LAST"), ("time", "TIME"), ("send", "SEND"), ("hw", "HW")]):
    y = 21 + i * 15
    text(label, [606, y, 30, 12], size=8)
    height = 28 if key == "hw" else 12
    diag_rows[key] = text("—", [636, y, 196, height], size=8, color=WHITE)
log_txt = text("", [606, 124, 226, 40], size=7.5)

# --- section E: SYNC with Live + computer-keyboard play (syntrx_sync.js, syntrx_keys.js)
section_e = len(boxes)
# shared strip order: [RUN lamp] [BPM] [SYNC BPM] [SYNC RUN] [RESYNC] [bar.beat] [unit-state word]
run_lamp = panel([846, 6, 12, 12], SECTION, border=2, radius=6)        # coloured by syntrx_strip.js (Live playing)
text("SYNC", [862, 4, 40, 14], size=8, color=WHITE, bold=True)
bpm_box = box("flonum", at([846, 20, 84, 26]), pres=[846, 20, 84, 26], varname="LiveBPM", numinlets=1, numoutlets=2,
              outlettype=["", "bang"], fontsize=16, fontname=FONT_BOLD, minimum=20.0, maximum=999.0,
              numdecimalplaces=1, textcolor=WHITE, bgcolor=SECTION, tricolor=RED)
text("BPM\nLIVE", [934, 20, 56, 26], size=7)
t_syncbpm = toggle([846, 49, 70, 16], "SYNC BPM", "Sync BPM", 1, automatable=True, on=GREEN)
t_syncrun = toggle([920, 49, 70, 16], "SYNC RUN", "Sync Run", 0, automatable=True, on=GREEN)
b_resync = button([846, 68, 70, 18], "RESYNC", "Resync", size=9, automatable=True, on=AMBER)
text("EXPERIMENTAL", [920, 71, 70, 13], size=6.5, color=RED, bold=True)              # RUN + RESYNC
strip = box("jsui", at([846, 89, 144, 20]), pres=[846, 89, 144, 20], filename="syntrx_strip.js", numinlets=1,
            numoutlets=1, outlettype=[""], border=0, varname="SyncStrip")
sync_txt = text("RUN off", [846, 111, 144, 12], size=6.5)
t_keys = toggle([846, 126, 50, 16], "KEYS", "Computer Keys", 0, on=GREEN)
text("SHIFT+ENTER", [900, 128, 90, 12], size=6.5)
keys_txt = text("KEYS off", [846, 145, 144, 20], size=6.5)

section_end = len(boxes)

# --- keyboard
keyboard = box("kslider", at([180, 137, 416, 28]), pres=[180, 137, 416, 28], numinlets=2, numoutlets=2,
               outlettype=["int", "int"], offset=48, range=37, mode=0, whitekeycolor=WHITE, blackkeycolor=BG,
               hkeycolor=RED, selectioncolor=RED)

# --- link overlay: greys the whole panel while the SYNTRX II is not reachable; clicks pass through (syntrx_link.js)
overlay = box("jsui", at([0, 0, W, H]), pres=[0, 0, W, H], filename="syntrx_link.js", numinlets=1, numoutlets=2,
              outlettype=["", ""], border=0, ignoreclick=1, varname="LinkOverlay")

# --- section backgrounds (emitted last in the box list: Max draws the FIRST box on top)
panel_a, panel_b, panel_c, panel_d, panel_e = [
    panel(rect, SECTION, border=1, radius=3)
    for rect in ([4, 2, 172, 165], [180, 2, 192, 132], [376, 2, 220, 132], [600, 2, 236, 165], [840, 2, 156, 165])]
panel([0, 0, W, H], BG)

# COMPACT view: DIAGNOSTICS hidden; the joystick section grows by COMPACT_GROW (taller, mod/bend beside it) and pushes
# TRANSPORT right; SYNC moves left into the freed space, so it stays at the right edge of the narrower device.
COMPACT_GROW = 40
SYNC_SHIFT = COMPACT_W - W


def shifted(bid, dx):
    rect = next(b["box"]["presentation_rect"] for b in boxes if b["box"]["id"] == bid)
    compact(bid, [rect[0] + dx, rect[1], rect[2], rect[3]])


ids = [b["box"]["id"] for b in boxes]
for bid in ids[section_c:section_d] + [panel_c]:
    shifted(bid, COMPACT_GROW)
for bid in ids[section_e:section_end] + [panel_e]:
    shifted(bid, SYNC_SHIFT)
compact_hidden.extend(ids[section_d:section_e] + [panel_d])
compact(panel_b, [180, 2, 192 + COMPACT_GROW, 163])
compact(keyboard, [376 + COMPACT_GROW, 137, 220, 28])
BADGE_X = {"wide": 720, "compact": 494}      # NOT CONNECTED badge: DIAGNOSTICS header / TRANSPORT header

# ============================== logic ==============================
node = obj("node.script syntrx_node.js @autostart 1 @watch 0", 20, 300, 1, 2, w=320)
router = obj("route status portmenu portsave diag clock log verdicts dump link", 20, 340, 2, 10, w=440)
line(node, router)


def show(outlet, target, x):
    """Router outlet -> [prepend set] -> comment."""
    p = obj("prepend set", x, 380, 1, 1)
    line(router, p, outlet)
    line(p, target)


show(0, status_txt, 20)
line(router, port_menu, 1)
port_store = box("newobj", [200, 420, 110, 22], "pattr syntrx_port", numinlets=1, numoutlets=3, outlettype=["", "", ""],
                 parameter_enable=1, saved_attribute_attributes=param("SYNTRX Port", "Port", 3, False))
line(router, port_store, 2)
diag_route = obj("route out ch msg time send hw", 300, 380, 2, 7, w=200)
line(router, diag_route, 3)
for i, key in enumerate(["out", "ch", "msg", "time", "send", "hw"]):
    p = obj("prepend set", 300 + i * 80, 420, 1, 1)
    line(diag_route, p, i)
    line(p, diag_rows[key])
show(4, clock_txt, 120)
show(5, log_txt, 520)
show(6, verdict_txt, 620)


def to_node(source, selector, x, y, outlet=0, store=None):
    """source -> [store] -> [prepend selector] -> node. A store object can be re-banged on 'dump'."""
    p = obj(f"prepend {selector}", x, y + 30, 1, 1)
    if store:
        s = obj(store, x, y, 2, 1, ["float"])
        line(source, s, outlet)
        line(s, p)
    else:
        line(source, p, outlet)
    line(p, node)
    return p


def press(source, message, x, y):
    """live.text button -> on press only -> message -> node. Returns the message box."""
    r = obj("route 1", x, y, 2, 2)
    line(source, r)
    m = msg(message, x, y + 30)
    line(r, m)
    line(m, node)
    return m


stored = []
for src, sel, x in [(n_channel, "channel", 20), (n_ccx, "ccx", 100), (n_ccy, "ccy", 180), (n_velocity, "velocity", 260),
                    (m_clock, "clockmode", 340), (t_clockss, "clocktransport", 420), (t_track, "trackmidi", 500),
                    (t_testmode, "testmode", 580)]:
    stored.append(to_node(src, sel, x, 480, store="f"))
store_boxes = [b["box"]["id"] for b in boxes if b["box"].get("text") == "f"]
for src, sel, x in [(d_joyx, "joyx", 680), (d_joyy, "joyy", 760), (s_mod, "mod", 840), (s_bend, "bend", 920)]:
    to_node(src, sel, x, 480)
to_node(port_menu, "port", 1000, 480)

# joystick drag -> the parameter numboxes (which own the values); numbox changes (automation, recall) redraw it
redraws = []
for outlet, numbox, selector, x in [(0, d_joyx, "setx", 680), (1, d_joyy, "sety", 760)]:
    line(joystick, numbox, outlet)
    redraws.append(obj(f"prepend {selector}", x, 540, 1, 1))
    line(numbox, redraws[-1])
    line(redraws[-1], joystick)
redraw_x, redraw_y = redraws
port_restore = obj("prepend restoreport", 200, 450, 1, 1)
line(port_store, port_restore)
line(port_restore, node)

# 'dump' from node (after the helper is ready): re-send every stored setting and the saved port
dump = obj("t b b", 20, 560, 1, 2, ["bang", "bang"])
line(router, dump, 7)
line(dump, port_store, 1)          # pattr: bang outputs the saved port
for s in store_boxes:
    line(dump, s, 0)

pressed = {message: press(src, message, x, 600) for src, message, x in [
    (b_refresh, "refresh", 20), (b_test, "testnote", 100), (b_off, "notesoff", 180), (b_start, "transport start", 260),
    (b_cont, "transport continue", 380), (b_stop, "transport stop", 520), (b_yes, "verdict responds", 640),
    (b_no, "verdict no response", 780)]}

# virtual keyboard: velocity arrives first (right outlet), the note triggers the pack
kpack = obj("pack 0 0", 20, 680, 2, 1)
line(keyboard, kpack, 1, 1)
line(keyboard, kpack, 0, 0)
kpre = obj("prepend kbd", 20, 710, 1, 1)
line(kpack, kpre)
line(kpre, node)

# track MIDI: every byte to node (forwarded to the SYNTRX port); optional pass-through to the device output
midi_in = obj("midiin", 600, 300, 1, 1, ["int"])
midi_pre = obj("prepend midi", 600, 330, 1, 1)
line(midi_in, midi_pre)
line(midi_pre, node)
thru_gate = obj("gate 1", 700, 330, 2, 1)
line(midi_in, thru_gate, 0, 1)
line(t_thru, thru_gate)
midi_out = obj("midiout", 700, 360, 1, 0, [])
line(thru_gate, midi_out)

# Live transport: is_playing + tempo observers, quarter-note metro for the device clock
this_device = obj("live.thisdevice", 900, 300, 1, 3, ["bang", "int", "int"])
lom = obj("t b b", 900, 330, 1, 2, ["bang", "bang"])
line(this_device, lom)
props_play = msg("property is_playing", 1000, 360)
props_tempo = msg("property tempo", 1150, 360)
obs_play = obj("live.observer", 1000, 420, 2, 2)
obs_tempo = obj("live.observer", 1150, 420, 2, 2)
line(lom, props_play, 1)
line(lom, props_tempo, 1)
line(props_play, obs_play)
line(props_tempo, obs_tempo)
path_msg = msg("path live_set", 900, 360)
line(lom, path_msg, 0)
lpath = obj("live.path", 900, 390, 1, 3)
line(path_msg, lpath)
line(lpath, obs_play, 0, 1)
line(lpath, obs_tempo, 0, 1)
to_node(obs_play, "playing", 1000, 450)
to_node(obs_tempo, "tempo", 1150, 450)
metro = obj("metro 4n @quantize 4n @active 1", 1300, 390, 2, 1, ["bang"], w=220)
beat_msg = msg("beat", 1300, 420)
line(metro, beat_msg)
line(beat_msg, node)

# SYNC: tempo both ways, Start/Stop with Live, RESYNC on the next bar; all transport goes through node
sync = obj("js syntrx_sync.js", 1500, 300, 1, 4, w=120)
sync_init = msg("init", 1500, 270)
line(lom, sync_init, 0)
line(sync_init, sync)
line(sync, node, 0)
line(sync, bpm_box, 1)
line(sync, sync_txt, 2)
line(sync, strip, 3)
line(strip, run_lamp)
line(beat_msg, sync)
for cmd in ("start", "continue", "stop"):          # button presses tell the strip what the SYNTRX was sent
    line(pressed[f"transport {cmd}"], sync)
for src, sel, x in [(m_clock, "clockmode", 1900), (t_clockss, "clockss", 1980)]:
    p = obj(f"prepend {sel}", x, 300, 1, 1)
    line(src, p)
    line(p, sync)
for src, sel, x in [(t_syncbpm, "link", 1500), (t_syncrun, "run", 1580), (bpm_box, "bpm", 1660), (obs_play, "playing", 1740)]:
    p = obj(f"prepend {sel}", x, 340, 1, 1)
    line(src, p)
    line(p, sync)
resync_on = obj("route 1", 1820, 340, 2, 2)
line(b_resync, resync_on)
resync_msg = msg("realign", 1820, 370)
line(resync_on, resync_msg)
line(resync_msg, sync)

# KEYS: computer keyboard as a note keyboard (only while the device has focus); Shift + Enter toggles it
keys = obj("js syntrx_keys.js", 1500, 480, 1, 3, w=120)
line(keys, node, 0)
line(keys, t_keys, 1)
line(keys, keys_txt, 2)
key_down = obj("key", 1500, 420, 0, 4, ["int", "int", "int", "int"])
key_up = obj("keyup", 1580, 420, 0, 4, ["int", "int", "int", "int"])
mods = obj("modifiers 30", 1660, 420, 1, 5, ["int"] * 5, w=90)
for src, sel, x in [(key_down, "keydown", 1500), (key_up, "keyup", 1580), (mods, "shift", 1660), (t_keys, "mode", 1760)]:
    p = obj(f"prepend {sel}", x, 450, 1, 1)
    line(src, p)
    line(p, keys)

# LINK: the overlay learns its instance token, tells node, polls node's link file and [midiinfo] (works without node)
link_id = msg("id ---link", 2000, 270)
line(this_device, link_id)
line(link_id, overlay)
line(overlay, node, 0)
port_info = obj("midiinfo", 2000, 330, 2, 1)
line(overlay, port_info, 1)
line(port_info, overlay)
link_pre = obj("prepend link", 2000, 380, 1, 1)
line(router, link_pre, 8)
line(link_pre, overlay)


# ============================== PERF window ==============================
# A floating window (pcontrol + thispatcher "window flags float", set before it opens, so Live stays full screen)
# with a big joystick, the BPM, the SYNC strip, transport and KEYS. It is a subpatcher of the device, so it needs no
# extra file and is rebuilt with the device; whether it is open is the stored "Perf Window" parameter, re-applied on
# load. All traffic is Max-side (inlet 1 in, outlet out), never through Node.
PERF_W, PERF_H = 520, 300


def subpatch(build):
    """Runs `build` with fresh box/line lists; returns them (box ids stay unique across the device)."""
    global boxes, lines
    outer = boxes, lines
    boxes, lines = [], []
    build()
    inner = {"boxes": boxes, "lines": lines}
    boxes, lines = outer
    return inner


def textbutton(pres, label, size=10, on=RED, mode=0):
    """A plain (non-parameter) button: the PERF window must not add parameters to the device."""
    return box("textbutton", at(pres), pres=pres, text=label, texton=label, mode=mode, fontsize=size, fontname=FONT_BOLD,
               numinlets=1, numoutlets=3, outlettype=["", "", "int"], bgcolor=SECTION, bgoncolor=on, textcolor=WHITE,
               textoncolor=WHITE, bordercolor=GRAY, rounded=4)


def build_perf():
    data_in = box("inlet", [400, 20, 30, 30], numinlets=0, numoutlets=1, outlettype=[""], comment="state in")
    box("inlet", [20, 20, 30, 30], numinlets=0, numoutlets=1, outlettype=[""], comment="pcontrol")   # inlet 0
    out = box("outlet", [400, 600, 30, 30], numinlets=1, numoutlets=0, comment="to the device")
    route = obj("route window joy bpm strip keys", 400, 60, 2, 6, w=220)
    line(data_in, route)
    window = obj("thispatcher", 20, 140, 1, 2)
    flags = msg("window flags float, window flags nogrow, window exec", 20, 100)
    line(route, flags, 0)
    line(flags, window)

    text("SYNTRX II · PERF", [12, 6, 200, 18], size=12, color=WHITE, bold=True)
    joy = box("jsui", at([10, 30, 300, 260]), pres=[10, 30, 300, 260], filename="syntrx_joystick.js", numinlets=1,
              numoutlets=2, outlettype=["", ""], border=0)
    line(route, joy, 1)
    lamp = panel([324, 44, 18, 18], SECTION, border=2, radius=9)
    bpm = box("flonum", at([350, 28, 160, 56]), pres=[350, 28, 160, 56], numinlets=1, numoutlets=2,
              outlettype=["", "bang"], fontsize=46, fontname=FONT_BOLD, minimum=20.0, maximum=999.0,
              numdecimalplaces=1, textcolor=WHITE, bgcolor=SECTION, tricolor=RED)
    line(route, bpm, 2)
    readout = box("jsui", at([324, 90, 186, 30]), pres=[324, 90, 186, 30], filename="syntrx_strip.js", numinlets=1,
                  numoutlets=1, outlettype=[""], border=0)
    line(route, readout, 3)
    line(readout, lamp)
    keys_state = text("KEYS off", [324, 236, 186, 30], size=10, color=WHITE)
    line(route, keys_state, 4)
    sent = [(textbutton([324, 128, 60, 30], "START", 11), "transport start"),
            (textbutton([388, 128, 60, 30], "CONTINUE", 9), "transport continue"),
            (textbutton([452, 128, 58, 30], "STOP", 11), "transport stop"),
            (textbutton([324, 176, 90, 26], "RESYNC", on=AMBER), "realign"),
            (textbutton([420, 176, 90, 26], "KEYS", on=GREEN), "keys"),
            (textbutton([420, 266, 90, 24], "CLOSE", on=GRAY), "close")]
    text("RUN · RESYNC: EXPERIMENTAL", [324, 160, 186, 13], size=6.5, color=RED, bold=True)
    text("SHIFT+ENTER = KEYS", [324, 210, 186, 14], size=7)
    for i, (button_id, message) in enumerate(sent):
        m = msg(message, 20 + i * 120, 520)
        line(button_id, m)
        line(m, out)
    for outlet, selector in [(0, "joyx"), (1, "joyy")]:
        p = obj(f"prepend {selector}", 20 + outlet * 100, 560, 1, 1)
        line(joy, p, outlet)
        line(p, out)
    p = obj("prepend bpm", 220, 560, 1, 1)
    line(bpm, p)
    line(p, out)
    panel([0, 0, PERF_W, PERF_H], BG)
    boxes.sort(key=lambda b: b["box"]["maxclass"] == "panel")


perf_patch = subpatch(build_perf)
perf_patch.update({"fileversion": 1, "appversion": {"major": 9, "minor": 1, "revision": 5, "architecture": "x64",
                                                    "modernui": 1},
                   "classnamespace": "box", "rect": [120.0, 120.0, float(PERF_W), float(PERF_H)], "openinpresentation": 1,
                   "default_fontsize": 10.0, "default_fontname": "Arial", "toolbarvisible": 0, "statusbarvisible": 0,
                   "enablehscroll": 0, "enablevscroll": 0, "description": "SYNTRX II PERF window"})
perf = box("newobj", [2200, 300, 60, 22], "p perf", numinlets=2, numoutlets=1, outlettype=[""], patcher=perf_patch)
perf_ctl = obj("pcontrol", 2200, 270, 1, 1)
line(perf_ctl, perf, 0, 0)
perf_open = obj("route 0 1", 2200, 180, 2, 3)
perf_store = obj("i", 2300, 150, 2, 1, ["int"])       # int: [route 0 1] would not match a float 1.
line(t_perf, perf_store)
line(perf_store, perf_open)
close_msg = msg("close", 2200, 210)
line(perf_open, close_msg, 0)
line(close_msg, perf_ctl)
opening = obj("t b b", 2280, 210, 1, 2, ["bang", "bang"])
line(perf_open, opening, 1)
float_msg = msg("window", 2350, 240)
line(opening, float_msg, 1)                      # right to left: float flags first, then open
line(float_msg, perf, 0, 1)
open_msg = msg("open", 2280, 240)
line(opening, open_msg, 0)
line(open_msg, perf_ctl)
reopen = obj("deferlow", 2300, 120, 1, 1)        # on load, after Live has built the device
line(this_device, reopen)
line(reopen, perf_store)

for src, outlet, selector, x in [(redraw_x, 0, "joy", 2400), (redraw_y, 0, "joy", 2400), (sync, 1, "bpm", 2480),
                                 (sync, 3, "strip", 2560), (keys, 2, "keys", 2640)]:
    p = obj(f"prepend {selector}", x, 260, 1, 1)
    line(src, p, outlet)
    line(p, perf, 0, 1)
from_perf = obj("route joyx joyy bpm transport realign keys close", 2200, 340, 2, 8, w=320)
line(perf, from_perf)
line(from_perf, d_joyx, 0)
line(from_perf, d_joyy, 1)
for outlet, selector, target, x in [(2, "bpm", sync, 2200), (3, "transport", node, 2280), (3, "transport", sync, 2360)]:
    p = obj(f"prepend {selector}", x, 370, 1, 1)
    line(from_perf, p, outlet)
    line(p, target)
line(from_perf, resync_msg, 4)
keys_toggle = msg("toggle", 2440, 370)
line(from_perf, keys_toggle, 5)
line(keys_toggle, keys)
perf_off = msg("0", 2520, 370)
line(from_perf, perf_off, 6)
line(perf_off, t_perf)

# ============================== COMPACT / WIDE ==============================
# thispatcher scripting moves/hides the boxes, "setwidth" resizes the device in Live. Live does not save the width,
# so the stored "Compact View" parameter is re-applied (deferred) on load.
by_id = {b["box"]["id"]: b["box"] for b in boxes}
for bid in list(compact_rects) + compact_hidden:
    by_id[bid].setdefault("varname", f"layout{bid.split('-')[1]}")


def layout_message(view):
    """One message box that puts every movable box where `view` ('wide' or 'compact') wants it."""
    parts = []
    for bid, rect in compact_rects.items():
        r = rect if view == "compact" else by_id[bid]["presentation_rect"]
        parts.append(f"script sendbox {by_id[bid]['varname']} presentation_rect {r[0]} {r[1]} {r[2]} {r[3]}")
    verb = "hide" if view == "compact" else "show"
    parts += [f"script {verb} {by_id[bid]['varname']}" for bid in compact_hidden]
    return ", ".join(parts)


layout = obj("thispatcher", 2700, 300, 1, 2)
view_store = obj("i", 2700, 180, 2, 1, ["int"])
view_pick = obj("route 0 1", 2700, 210, 2, 3)
line(t_compact, view_store)
line(view_store, view_pick)
line(reopen, view_store)
for outlet, view, width in [(0, "wide", W), (1, "compact", COMPACT_W)]:
    for row, (message, target) in enumerate([(layout_message(view), layout), (f"setwidth {width}", this_device),
                                             (f"badge {BADGE_X[view]}", overlay)]):
        m = box("message", [2700 + outlet * 300, 240 + row * 25, 280, 22], message, numinlets=2, numoutlets=1,
                outlettype=[""])
        line(view_pick, m, outlet)
        line(m, target)

text(f"{NAME} — generated by device/build_device.py; edit that script, not this patcher.", [20, 260, 600, 14], size=9)
del boxes[-1]["box"]["presentation"], boxes[-1]["box"]["presentation_rect"]

# Max draws the first box on top: the link overlay comes first, panels last (see build notes).
boxes.sort(key=lambda b: (b["box"]["id"] != overlay, b["box"]["maxclass"] == "panel"))

# Push / Move banks (live.banks storage), ordered as on the panel. Only Automated parameters can be banked.
BANKS = [("Perform", ["Joystick X", "Joystick Y", "Mod Wheel", "Pitch Bend", "Velocity"]),
         ("Transport", ["Start", "Continue", "Stop", "Clock Mode", "Clock Start Stop", "Sync BPM", "Sync Run", "Resync"])]


def parameters():
    """The patcher's parameter table: every parameter object plus the Push banks (8 slots each, '-' = empty)."""
    table = {}
    for entry in boxes:
        b = entry["box"]
        if b.get("parameter_enable"):
            v = b["saved_attribute_attributes"]["valueof"]
            table[b["id"]] = [v["parameter_longname"], v["parameter_shortname"], 0]
    table["parameterbanks"] = {str(i): {"index": i, "name": name, "parameters": (names + ["-"] * 8)[:8]}
                               for i, (name, names) in enumerate(BANKS)}
    table["inherited_shortname"] = 1
    return table


patcher = {"patcher": {
    "fileversion": 1, "appversion": {"major": 9, "minor": 1, "revision": 5, "architecture": "x64", "modernui": 1},
    "classnamespace": "box", "rect": [80.0, 80.0, 1400.0, 900.0], "openrect": [0.0, 0.0, float(W), float(H)],
    "bglocked": 0, "openinpresentation": 1, "default_fontsize": 10.0, "default_fontface": 0, "default_fontname": "Arial",
    "gridonopen": 1, "gridsize": [15.0, 15.0], "gridsnaponopen": 1, "objectsnaponopen": 1, "statusbarvisible": 2,
    "toolbarvisible": 1, "boxanimatetime": 200, "enablehscroll": 1, "enablevscroll": 1, "devicewidth": float(W),
    "description": f"{NAME}: plays the Erica Synths SYNTRX II from Live over one chosen CoreMIDI port "
                   "(notes, velocity, pitch bend, mod wheel CC1, joystick X/Y CCs, experimental Start/Continue/Stop, MIDI clock).",
    "digest": "Erica Synths SYNTRX II MIDI controller", "tags": "Erica SYNTRX MIDI controller clock", "style": "",
    "subpatcher_template": "", "boxes": boxes, "lines": lines, "parameters": parameters(), "dependency_cache": [],
    "autosave": 0}}


def write():
    """Writes the .maxpat and the .amxd next to this script; returns the .amxd size."""
    maxpat = json.dumps(patcher, indent=1, ensure_ascii=False)
    with open(os.path.join(HERE, f"{NAME}.maxpat"), "w", encoding="utf-8") as f:
        f.write(maxpat)
    body = maxpat.encode("utf-8")
    amxd = (b"ampf" + struct.pack("<I", 4) + b"mmmm" + b"meta" + struct.pack("<I", 4) + struct.pack("<I", 0)
            + b"ptch" + struct.pack("<I", len(body)) + body)
    with open(os.path.join(HERE, f"{NAME}.amxd"), "wb") as f:
        f.write(amxd)
    return len(amxd)


if __name__ == "__main__":
    size = write()
    print(f"wrote {NAME}.amxd ({len(boxes)} boxes, {len(lines)} lines, {size} bytes)")
