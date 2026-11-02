// 3D joystick for the SYNTRX II Controller (Max jsui, ES5). Drag to move, Shift = fine, double-click = center.
// Outlets: 0 = X (0..127), 1 = Y (0..127). Inlet: "setx v" / "sety v" redraw only (the live.numbox parameters own
// the values, so automation and saved state flow back here without feedback); "center" moves and outputs.
inlets = 1;
outlets = 2;

mgraphics.init();
mgraphics.relative_coords = 0;
mgraphics.autofill = 0;

var MAX_TILT = 0.5;                       // sin of the stick's full deflection (30 degrees)
var ELEVATION = 0.7;                      // camera elevation in radians; flattens the base into an ellipse
var FINE = 0.25;                          // Shift-drag scale
var value = [0, 0];
var dragFrom = null;

function clamp(v) {
    return Math.max(0, Math.min(127, v));
}

function setx(v) {
    value[0] = clamp(v);
    mgraphics.redraw();
}

function sety(v) {
    value[1] = clamp(v);
    mgraphics.redraw();
}

function emit(x, y) {
    x = Math.round(clamp(x));
    y = Math.round(clamp(y));
    if (x !== value[0]) { value[0] = x; outlet(0, x); }
    if (y !== value[1]) { value[1] = y; outlet(1, y); }
    mgraphics.redraw();
}

function center() {
    emit(64, 64);
}

// Screen geometry for the current box size: pivot, base radius, stick length.
function geometry() {
    var w = mgraphics.size[0], h = mgraphics.size[1];
    var radius = Math.min(w * 0.46, h * 0.62);
    var squash = Math.sin(ELEVATION);
    var pivotY = h - radius * squash - 2;
    return { cx: w / 2, cy: pivotY, r: radius, squash: squash, len: (pivotY - 10) / 0.99 };
}

// Projects a point in joystick space (x right, y away from the viewer, z up) onto the screen.
function project(g, x, y, z) {
    return [g.cx + x, g.cy - (z * Math.cos(ELEVATION) + y * g.squash)];
}

function radial(x, y, r, inner, outer) {
    var p = mgraphics.pattern_create_radial(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    p.add_color_stop_rgba(0, inner[0], inner[1], inner[2], 1);
    p.add_color_stop_rgba(1, outer[0], outer[1], outer[2], 1);
    return p;
}

function ellipseAt(x, y, rx, ry) {
    mgraphics.ellipse(x - rx, y - ry, rx * 2, ry * 2);
}

function paintBase(g) {
    var p = mgraphics.pattern_create_linear(0, g.cy - g.r * g.squash, 0, g.cy + g.r * g.squash);
    p.add_color_stop_rgba(0, 0.05, 0.05, 0.05, 1);
    p.add_color_stop_rgba(1, 0.17, 0.17, 0.17, 1);
    mgraphics.set_source(p);
    ellipseAt(g.cx, g.cy, g.r, g.r * g.squash);
    mgraphics.fill_preserve();
    mgraphics.set_source_rgba(0.32, 0.32, 0.32, 1);
    mgraphics.set_line_width(1);
    mgraphics.stroke();
    mgraphics.set_source_rgba(0.24, 0.24, 0.24, 1);
    ellipseAt(g.cx, g.cy, g.r * 0.55, g.r * 0.55 * g.squash);
    mgraphics.stroke();
    mgraphics.move_to(g.cx - g.r, g.cy);
    mgraphics.line_to(g.cx + g.r, g.cy);
    mgraphics.move_to(g.cx, g.cy - g.r * g.squash);
    mgraphics.line_to(g.cx, g.cy + g.r * g.squash);
    mgraphics.stroke();
}

function paint() {
    var g = geometry();
    var dx = (value[0] - 63.5) / 63.5 * MAX_TILT;
    var dy = (value[1] - 63.5) / 63.5 * MAX_TILT;
    var dz = Math.sqrt(1 - dx * dx - dy * dy);
    var tip = project(g, dx * g.len, dy * g.len, dz * g.len);
    var shadow = project(g, dx * g.r * 1.4, dy * g.r * 1.4, 0);
    var ball = g.len * 0.2;

    paintBase(g);

    mgraphics.set_source_rgba(0, 0, 0, 0.45);
    ellipseAt(shadow[0], shadow[1], ball * 1.1, ball * 1.1 * g.squash);
    mgraphics.fill();

    // rubber boot leans a little toward the stick
    var boot = project(g, dx * g.r * 0.25, dy * g.r * 0.25, 0);
    mgraphics.set_source(radial(boot[0], boot[1] - 2, g.r * 0.3, [0.3, 0.3, 0.3], [0.06, 0.06, 0.06]));
    ellipseAt(boot[0], boot[1] - 2, g.r * 0.3, g.r * 0.3 * g.squash + 3);
    mgraphics.fill();

    mgraphics.set_line_cap("round");
    mgraphics.set_source_rgba(0.1, 0.1, 0.1, 1);
    mgraphics.set_line_width(ball * 0.75);
    mgraphics.move_to(g.cx, g.cy - 2);
    mgraphics.line_to(tip[0], tip[1]);
    mgraphics.stroke();
    mgraphics.set_source_rgba(0.55, 0.55, 0.55, 1);
    mgraphics.set_line_width(ball * 0.22);
    mgraphics.move_to(g.cx - ball * 0.15, g.cy - 2);
    mgraphics.line_to(tip[0] - ball * 0.15, tip[1]);
    mgraphics.stroke();

    mgraphics.set_source(radial(tip[0], tip[1], ball, [1, 0.55, 0.5], [0.55, 0.06, 0.04]));
    ellipseAt(tip[0], tip[1], ball, ball);
    mgraphics.fill();
}

function onclick(x, y, button, cmd, shift) {
    dragFrom = { x: x, y: y, shift: shift, value: [value[0], value[1]] };
}

// Relative drag: one base diameter of mouse travel sweeps the full 0..127 range.
function ondrag(x, y, button, cmd, shift) {
    if (!button) {
        dragFrom = null;
        return;
    }
    if (!dragFrom) {
        return;
    }
    if (shift !== dragFrom.shift) {       // re-anchor so toggling fine mode mid-drag doesn't jump
        onclick(x, y, button, cmd, shift);
    }
    var g = geometry();
    var scale = 127 / (g.r * 2) * (shift ? FINE : 1);
    emit(dragFrom.value[0] + (x - dragFrom.x) * scale, dragFrom.value[1] - (y - dragFrom.y) * scale);
}

function ondblclick() {
    center();
}

function onresize() {
    mgraphics.redraw();
}
