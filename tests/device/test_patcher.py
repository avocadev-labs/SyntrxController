#!/usr/bin/env python3
"""Structural checks for the generated SYNTRX II Controller patcher (no Max needed).

Checks the .amxd container, inlet/outlet indices of every patch line, object I/O counts against the counts used by
Cycling '74's own help patchers, presentation layout bounds, panel z-order, unique parameter names, and that every
message the patcher sends to Node has a handler (and vice versa)."""
import json
import os
import re
import struct
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEVICE = os.path.join(ROOT, "device")
AMXD = os.path.join(DEVICE, "SYNTRX II Controller.amxd")

# (numinlets, numoutlets) as found in Max 9's bundled help patchers.
IO = {"live.observer": (2, 2), "live.path": (1, 3), "live.thisdevice": (1, 3), "node.script": (1, 2), "umenu": (1, 3),
      "kslider": (2, 2), "pattr": (1, 3), "midiin": (1, 1), "midiout": (1, 0), "live.text": (1, 2), "live.dial": (1, 2),
      "live.slider": (1, 2), "live.numbox": (1, 2), "live.menu": (1, 3), "metro": (2, 1), "message": (2, 1),
      "comment": (1, 0), "panel": (1, 0), "f": (2, 1), "prepend": (1, 1), "gate": (2, 1), "pack": (2, 1),
      "midiinfo": (2, 1), "textbutton": (1, 3), "thispatcher": (1, 2), "pcontrol": (1, 1), "inlet": (0, 1),
      "outlet": (1, 0), "deferlow": (1, 1), "flonum": (1, 2), "i": (2, 1)}

MIN_TEXT, STATE_TEXT, MIN_KEY_H, BPM_TEXT = 8.5, 12, 16, 18
CHAR_W, LINE_H = 0.58, 1.15          # estimated glyph width and line height, as multiples of the font size


def text_fits(content, size, rect, padding=0):
    """True when `content` at `size` px fits the rect (estimate: CHAR_W * size per glyph, LINE_H * size per line)."""
    lines = str(content).split("\n")
    return (max(len(x) for x in lines) * size * CHAR_W <= rect[2] - padding
            and len(lines) * size * LINE_H <= rect[3] + 0.5)


def overlaps(a, b):
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]


def layout_problems(boxes, rects=None, hidden=()):
    """Overlap and text-fit problems of a presentation. `rects` overrides presentation rects by box id; boxes in
    `hidden`, panels and click-through overlays are ignored for overlaps."""
    rects = rects or {}
    shown = [b for b in boxes if b.get("presentation") and b["id"] not in hidden]
    rect = lambda b: rects.get(b["id"], b["presentation_rect"])
    problems = []
    solid = [b for b in shown if b["maxclass"] != "panel" and not b.get("ignoreclick")]
    for i, a in enumerate(solid):
        for b in solid[i + 1:]:
            if overlaps(rect(a), rect(b)):
                problems.append(f"overlap: {a['maxclass']} {a.get('text', a.get('varname'))!r} {rect(a)} / "
                                f"{b['maxclass']} {b.get('text', b.get('varname'))!r} {rect(b)}")
    for b in shown:
        size = b.get("fontsize")
        if size is not None and size < MIN_TEXT:
            problems.append(f"text below {MIN_TEXT} px: {b.get('text')!r} {size}")
        if b["maxclass"] == "comment" and not text_fits(b["text"], size, rect(b)):
            problems.append(f"text does not fit: {b['text']!r} at {size} px in {rect(b)}")
        if b["maxclass"] in ("live.text", "textbutton"):
            if rect(b)[3] < MIN_KEY_H:
                problems.append(f"button under {MIN_KEY_H} px tall: {b['text']!r} {rect(b)}")
            for label in {b.get("text", ""), b.get("texton", "")}:
                if not text_fits(label, size, rect(b), padding=4):
                    problems.append(f"button label does not fit: {label!r} at {size} px in {rect(b)}")
    return problems


def load():
    with open(AMXD, "rb") as f:
        data = f.read()
    assert data[:4] == b"ampf" and data[8:12] == b"mmmm", "MIDI effect container header"
    assert data[12:16] == b"meta" and data[24:28] == b"ptch"
    (length,) = struct.unpack("<I", data[28:32])
    body = data[32:]
    assert len(body) == length, "ptch length matches"
    return json.loads(body.decode("utf-8"))["patcher"]


def name(box):
    return box["maxclass"] if box["maxclass"] != "newobj" else box["text"].split(" ")[0]


def subpatchers(patcher):
    return [b["box"]["patcher"] for b in patcher["boxes"] if "patcher" in b["box"]]


class PatcherTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.patcher = load()
        cls.boxes = {b["box"]["id"]: b["box"] for b in cls.patcher["boxes"]}
        cls.perf = next(b["box"] for b in cls.patcher["boxes"] if b["box"].get("text") == "p perf")
        cls.all_patchers = [cls.patcher] + subpatchers(cls.patcher)

    def name(self, box):
        return name(box)

    def every_box(self):
        return [b["box"] for p in self.all_patchers for b in p["boxes"]]

    def test_io_counts_match_max(self):
        for box in self.every_box():
            n = self.name(box)
            if n == "route":
                self.assertEqual((box["numinlets"], box["numoutlets"]), (2, len(box["text"].split()) ), box["text"])
            elif n == "t":
                self.assertEqual(box["numoutlets"], len(box["text"].split()) - 1, box["text"])
            elif n in IO:
                self.assertEqual((box["numinlets"], box["numoutlets"]), IO[n], f"{n} {box.get('text', '')}")

    def test_jsui_io_matches_script(self):
        for box in self.every_box():
            if box["maxclass"] == "jsui":
                with open(os.path.join(DEVICE, box["filename"]), encoding="utf-8") as f:
                    script = f.read()
                declared = tuple(int(re.search(rf"^{k} = (\d+);", script, re.M).group(1)) for k in ("inlets", "outlets"))
                self.assertEqual((box["numinlets"], box["numoutlets"]), declared, box["filename"])

    def test_lines_use_valid_ports(self):
        for patcher in self.all_patchers:
            boxes = {b["box"]["id"]: b["box"] for b in patcher["boxes"]}
            for entry in patcher["lines"]:
                (src, outlet), (dst, inlet) = entry["patchline"]["source"], entry["patchline"]["destination"]
                self.assertIn(src, boxes)
                self.assertIn(dst, boxes)
                self.assertLess(outlet, boxes[src]["numoutlets"], f"{boxes[src].get('text')} outlet {outlet}")
                self.assertLess(inlet, boxes[dst]["numinlets"], f"{boxes[dst].get('text')} inlet {inlet}")

    def view(self, setwidth):
        """(rects by box id, hidden box ids, badge x) that the COMPACT/WIDE message boxes for `setwidth` apply."""
        by_name = {b["varname"]: bid for bid, b in self.boxes.items() if "varname" in b}
        lines = [(e["patchline"]["source"], e["patchline"]["destination"][0]) for e in self.patcher["lines"]]
        width_msg = next(i for i, b in self.boxes.items() if b.get("text") == f"setwidth {setwidth}")
        source = next(s for s, d in lines if d == width_msg)
        siblings = [self.boxes[d]["text"] for s, d in lines if s == source]
        script = next(t for t in siblings if t.startswith("script "))
        badge = int(next(t for t in siblings if t.startswith("badge ")).split()[1])
        rects, hidden = {}, set()
        for part in script.split(", "):
            words = part.split()
            if words[1] == "sendbox":
                self.assertEqual(words[3], "presentation_rect")
                rects[by_name[words[2]]] = [float(v) for v in words[4:8]]
            elif words[1] == "hide":
                hidden.add(by_name[words[2]])
        return rects, hidden, badge

    def test_compact_view(self):
        rects, hidden, badge = self.view(800)
        boxes = list(self.boxes.values())
        self.assertEqual(layout_problems(boxes, rects, hidden), [])
        for b in boxes:
            if b.get("presentation") and b["id"] not in hidden and not b.get("ignoreclick") and b["maxclass"] != "panel":
                x, y, w, h = rects.get(b["id"], b["presentation_rect"])
                self.assertLessEqual(x + w, 800, f"{b['maxclass']} {b.get('text', b.get('varname'))} past the edge")
        diag = next(b["id"] for b in boxes if b.get("text") == "DIAGNOSTICS")
        self.assertIn(diag, hidden)
        joystick = next(b["id"] for b in boxes if b.get("filename") == "syntrx_joystick.js")
        self.assertGreaterEqual(rects[joystick][2:], [140, 130])
        bpm = next(b["id"] for b in boxes if b.get("varname") == "LiveBPM")
        self.assertGreater(rects[bpm][0], 600, "SYNC stays at the right edge")
        self.assertTrue(500 < badge + 112 <= 800 and badge > 0, "badge visible in the narrower device")

    def test_wide_view_restores_the_built_layout(self):
        rects, hidden, _ = self.view(1000)
        self.assertEqual(hidden, set())
        for bid, rect in rects.items():
            self.assertEqual(rect, self.boxes[bid]["presentation_rect"])
        compact_rects, compact_hidden, _ = self.view(800)
        self.assertEqual(set(rects), set(compact_rects), "WIDE moves back every box COMPACT moves")
        script = next(b["text"] for b in self.boxes.values() if b.get("text", "").startswith("script ") and "show" in b["text"])
        self.assertEqual({p.split()[2] for p in script.split(", ") if p.split()[1] == "show"},
                         {self.boxes[b]["varname"] for b in compact_hidden})

    def test_view_and_perf_reapplied_on_load_from_stored_params(self):
        lines = [(e["patchline"]["source"][0], e["patchline"]["destination"][0]) for e in self.patcher["lines"]]
        deferlow = next(i for i, b in self.boxes.items() if b.get("text") == "deferlow")
        stores = [d for s, d in lines if s == deferlow]
        self.assertEqual(sorted(self.boxes[d]["text"] for d in stores), ["i", "i"])
        for store in stores:
            source = next(s for s, d in lines if d == store and s != deferlow)
            param = self.boxes[source]["saved_attribute_attributes"]["valueof"]
            self.assertEqual(param["parameter_invisible"], 1, "stored only: a view is not automation")
            self.assertIn(param["parameter_longname"], {"Compact View", "Perf Window"})

    def test_scripting_names_have_no_spaces(self):
        names = [b["varname"] for b in self.boxes.values() if "varname" in b]
        self.assertEqual(len(names), len(set(names)))
        self.assertFalse([n for n in names if " " in n])

    def test_perf_window(self):
        inner = self.perf["patcher"]
        boxes = [b["box"] for b in inner["boxes"]]
        inlets = sorted((b for b in boxes if b["maxclass"] == "inlet"), key=lambda b: b["patching_rect"][0])
        self.assertEqual(len(inlets), self.perf["numinlets"])
        self.assertEqual(inlets[0]["comment"], "pcontrol", "pcontrol drives the leftmost inlet")
        self.assertEqual(sum(b["maxclass"] == "outlet" for b in boxes), self.perf["numoutlets"])
        self.assertFalse(any(b.get("parameter_enable") for b in boxes), "the PERF window adds no parameters")
        self.assertEqual(inner["openinpresentation"], 1)
        w, h = inner["rect"][2:]
        for b in boxes:
            if b.get("presentation"):
                x, y, bw, bh = b["presentation_rect"]
                self.assertTrue(x >= 0 and y >= 0 and x + bw <= w and y + bh <= h, b["presentation_rect"])
        self.assertEqual(layout_problems(boxes), [])
        kinds = [b["maxclass"] for b in boxes]
        self.assertTrue(all(k == "panel" for k in kinds[kinds.index("panel"):]), "panels last")
        bpm = next(b for b in boxes if b["maxclass"] == "flonum")
        self.assertGreaterEqual(bpm["fontsize"], 48)
        joy = next(b for b in boxes if b.get("filename") == "syntrx_joystick.js")
        self.assertGreaterEqual(joy["presentation_rect"][2:], [140, 130], "bigger than the device joystick")
        flags = next(b for b in boxes if b.get("text", "").startswith("window flags float"))
        self.assertTrue(flags["text"].endswith("window exec"))
        self.assertTrue(any(b.get("text", "").startswith("route window") for b in boxes))

    def test_perf_flags_set_before_open_and_reopened_on_load(self):
        lines = [(e["patchline"]["source"], e["patchline"]["destination"]) for e in self.patcher["lines"]]
        text = lambda bid: self.boxes[bid].get("text", "")
        pcontrol = next(i for i, b in self.boxes.items() if text(i) == "pcontrol")
        self.assertIn(([pcontrol, 0], [self.perf["id"], 0]), lines)
        trigger = next(s[0] for s, d in lines if text(d[0]) == "open" and text(s[0]) == "t b b")
        fired = {s[1]: text(d[0]) for s, d in lines if s[0] == trigger}
        self.assertEqual(fired, {1: "window", 0: "open"}, "t b b fires right to left: float flags, then open")
        this_device = next(i for i, b in self.boxes.items() if text(i).startswith("live.thisdevice"))
        self.assertTrue(any(s[0] == this_device and text(d[0]) == "deferlow" for s, d in lines), "re-opened on load")

    def test_presentation_fits_device(self):
        width, height = self.patcher["devicewidth"], 169
        for box in self.boxes.values():
            if box.get("presentation"):
                x, y, w, h = box["presentation_rect"]
                self.assertTrue(x >= 0 and y >= 0 and x + w <= width and y + h <= height, f"{box['maxclass']} {box['presentation_rect']}")

    def test_layout_no_overlaps_and_text_fits(self):
        self.assertEqual(layout_problems(list(self.boxes.values())), [])

    def test_state_words_and_bpm_are_big(self):
        by_text = {b.get("text"): b for b in self.boxes.values() if b["maxclass"] == "comment"}
        self.assertGreaterEqual(by_text["MIDI port: starting…"]["fontsize"], STATE_TEXT)
        bpm = next(b for b in self.boxes.values() if b.get("varname") == "LiveBPM")
        self.assertGreaterEqual(bpm["fontsize"], BPM_TEXT)

    def test_panels_drawn_behind_controls(self):
        kinds = [b["box"]["maxclass"] for b in self.patcher["boxes"]]
        first_panel = kinds.index("panel")
        self.assertTrue(all(k == "panel" for k in kinds[first_panel:]), "panels must be last in boxes")

    def test_link_overlay_on_top_and_click_through(self):
        first = self.patcher["boxes"][0]["box"]
        self.assertEqual(first.get("filename"), "syntrx_link.js", "overlay must be the first box (drawn on top)")
        self.assertEqual(first["ignoreclick"], 1, "controls under the overlay stay usable")
        self.assertEqual(first["presentation_rect"], [0, 0, self.patcher["devicewidth"], 169], "overlay covers the device")

    def test_link_dir_matches_node(self):
        with open(os.path.join(DEVICE, "syntrx_link.js")) as f:
            overlay = re.search(r'var LINK_DIR = "([^"]+)"', f.read()).group(1)
        with open(os.path.join(DEVICE, "lib", "config.js")) as f:
            node = re.search(r"LINK_DIR: '([^']+)'", f.read()).group(1)
        self.assertEqual(overlay, node)

    def test_parameter_names_unique_and_typed(self):
        names = [b["saved_attribute_attributes"]["valueof"]["parameter_longname"] for b in self.boxes.values() if b.get("parameter_enable")]
        self.assertEqual(len(names), len(set(names)))
        automatable = {b["saved_attribute_attributes"]["valueof"]["parameter_longname"] for b in self.boxes.values()
                       if b.get("parameter_enable") and b["saved_attribute_attributes"]["valueof"]["parameter_invisible"] == 0}
        self.assertEqual(automatable, {"Joystick X", "Joystick Y", "Mod Wheel", "Pitch Bend", "Velocity", "Start", "Continue",
                                       "Stop", "Resync", "Clock Mode", "Clock Start Stop", "Sync BPM", "Sync Run"})

    def test_push_banks(self):
        params = self.patcher["parameters"]
        automatable = {b["saved_attribute_attributes"]["valueof"]["parameter_longname"] for b in self.boxes.values()
                       if b.get("parameter_enable") and b["saved_attribute_attributes"]["valueof"]["parameter_invisible"] == 0}
        banks = params["parameterbanks"]
        self.assertEqual([banks[k]["name"] for k in sorted(banks)], ["Perform", "Transport"])
        for key, bank in banks.items():
            self.assertEqual(bank["index"], int(key))
            self.assertEqual(len(bank["parameters"]), 8, bank["name"])
            self.assertLessEqual({p for p in bank["parameters"] if p != "-"}, automatable, "only Automated params reach Push")
        self.assertEqual(banks["0"]["parameters"][:5], ["Joystick X", "Joystick Y", "Mod Wheel", "Pitch Bend", "Velocity"])
        banked = {p for bank in banks.values() for p in bank["parameters"]} - {"-"}
        self.assertEqual(banked, automatable, "every Automated parameter is on a bank")
        for bid, entry in params.items():
            if bid.startswith("obj-"):
                self.assertEqual(entry[0], self.boxes[bid]["saved_attribute_attributes"]["valueof"]["parameter_longname"])

    def test_documented_defaults(self):
        initial = {b["saved_attribute_attributes"]["valueof"]["parameter_longname"]: b["saved_attribute_attributes"]["valueof"].get("parameter_initial")
                   for b in self.boxes.values() if b.get("parameter_enable")}
        self.assertEqual(initial["Joystick X CC"], [70])
        self.assertEqual(initial["Joystick Y CC"], [71])
        self.assertEqual(initial["MIDI Channel"], [1])
        self.assertEqual(initial["Clock Mode"], [0], "clock OFF by default: no duplicate stream unless chosen")

    def test_node_messages_have_handlers(self):
        with open(os.path.join(DEVICE, "syntrx_node.js")) as f:
            entry = f.read()
        block = entry[entry.index("const handlers = {"):entry.index("};", entry.index("const handlers = {"))]
        handlers = set(re.findall(r"^\s{4}(\w+): \(", block, re.M))
        to_node = {e["patchline"]["source"][0] for e in self.patcher["lines"]
                   if self.boxes[e["patchline"]["destination"][0]].get("text", "").startswith("node.script")}
        sent = set()
        for box in self.boxes.values():
            text = box.get("text", "")
            if box["maxclass"] == "newobj" and text.startswith("prepend ") and box["id"] in to_node:
                sent.add(text.split()[1])
            if box["maxclass"] == "message" and box["id"] in to_node:
                sent.add(text.split()[0])
        for js in ("syntrx_sync.js", "syntrx_keys.js", "syntrx_link.js"):                 # js objects wired straight into node
            with open(os.path.join(DEVICE, js)) as f:
                sent |= set(re.findall(r'outlet\(0, "(\w+)"', f.read()))
        self.assertEqual(sent - handlers, set(), "patcher sends a message Node does not handle")
        self.assertEqual(handlers - sent, set(), "Node handler never reached from the patcher")

    def test_node_outputs_are_routed(self):
        with open(os.path.join(DEVICE, "lib", "device.js")) as f:
            device = f.read()
        emitted = set(re.findall(r"this\.outlet\('(\w+)'", device)) | {"status", "diag", "log"}
        router = next(b for b in self.boxes.values() if b.get("text", "").startswith("route status"))
        self.assertEqual(emitted, set(router["text"].split()[1:]))

    def test_no_sysex_or_program_change_objects(self):
        for box in self.boxes.values():
            self.assertNotIn(self.name(box), {"sxformat", "sysexin", "pgmout", "noteout", "ctlout"}, "all output goes through the helper")


if __name__ == "__main__":
    sys.exit(0 if unittest.main(exit=False).result.wasSuccessful() else 1)
