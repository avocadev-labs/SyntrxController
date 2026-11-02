// 3D joystick for the SYNTRX II Controller (Max jsui, ES5), drawn after the hardware: black bezel with four screws,
// recessed bowl, chrome pivot and rod, black grip. Drag to move, Shift = fine, double-click = center.
// Outlets: 0 = X (0..127), 1 = Y (0..127). Inlet: "setx v" / "sety v" redraw only (the live.numbox parameters own
// the values, so automation and saved state flow back here without feedback); "center" moves and outputs.
// Redraws only when a value or the box size changes (no idle repaint). The static housing is drawn once per size into
// an offscreen image at 2x, so it stays crisp on Retina screens and each repaint only draws the stick.
inlets = 1;
outlets = 2;

mgraphics.init();
mgraphics.relative_coords = 0;
mgraphics.autofill = 0;

var MAX_TILT = 0.5;                       // sin of the stick's full deflection (30 degrees)
var ELEVATION = 0.85;                     // camera elevation in radians; flattens the bezel into an ellipse
var STICK = 1.15;                         // stick length relative to the bezel radius (product photos)
var FINE = 0.25;                          // Shift-drag scale
var value = [0, 0];
var dragFrom = null;
var HIDPI = 2;                            // offscreen scale for the cached housing
var cache = { image: null, w: 0, h: 0 };

function clamp(v) {
    return Math.max(0, Math.min(127, v));
}

/** Stores a value; returns true when it changed (and so needs a repaint). */
function store(axis, v) {
    v = clamp(v);
    if (v === value[axis]) return false;
    value[axis] = v;
    return true;
}

function setx(v) {
    if (store(0, Number(v))) mgraphics.redraw();
}

function sety(v) {
    if (store(1, Number(v))) mgraphics.redraw();
}

function emit(x, y) {
    var movedX = store(0, Math.round(clamp(x))), movedY = store(1, Math.round(clamp(y)));
    if (movedX) outlet(0, value[0]);
    if (movedY) outlet(1, value[1]);
    if (movedX || movedY) mgraphics.redraw();
}

function center() {
    emit(64, 64);
}

// Screen geometry for the current box size: pivot, bezel radius, stick length.
function geometry() {
    var w = mgraphics.size[0], h = mgraphics.size[1];
    var squash = Math.sin(ELEVATION);
    // the bezel's front edge, the fully pushed-away stick and its cap must all fit the box height
    var radius = Math.min(w * 0.48, (h - 3) / (squash + STICK * 0.95 + 0.11));
    var pivotY = h - radius * squash - 2;
    return { cx: w / 2, cy: pivotY, r: radius, squash: squash, len: radius * STICK };
}

// Projects a point in joystick space (x right, y away from the viewer, z up) onto the screen.
function project(g, x, y, z) {
    return [g.cx + x, g.cy - (z * Math.cos(ELEVATION) + y * g.squash)];
}

// Gradient stops are [offset, grey] pairs: the panel is monochrome.
function stops(pattern, list) {
    for (var i = 0; i < list.length; i++) {
        pattern.add_color_stop_rgba(list[i][0], list[i][1], list[i][1], list[i][1], 1);
    }
    return pattern;
}

function ellipseAt(m, x, y, rx, ry) {
    m.ellipse(x - rx, y - ry, rx * 2, ry * 2);
}

// A shaded cylinder from a to b (screen points), widths wa/wb, lit from the left like the product photos.
function cylinder(a, b, wa, wb, shade) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len, ny = dx / len;
    if (nx > 0) { nx = -nx; ny = -ny; }                // gradient always runs from the left edge
    var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, half = (wa + wb) / 4;
    mgraphics.set_source(stops(mgraphics.pattern_create_linear(mx + nx * half, my + ny * half, mx - nx * half, my - ny * half), shade));
    mgraphics.move_to(a[0] + nx * wa / 2, a[1] + ny * wa / 2);
    mgraphics.line_to(b[0] + nx * wb / 2, b[1] + ny * wb / 2);
    mgraphics.line_to(b[0] - nx * wb / 2, b[1] - ny * wb / 2);
    mgraphics.line_to(a[0] - nx * wa / 2, a[1] - ny * wa / 2);
    mgraphics.close_path();
    mgraphics.fill();
}

var CHROME = [[0, 0.22], [0.3, 0.95], [0.55, 0.62], [1, 0.12]];
var GRIP = [[0, 0.03], [0.28, 0.3], [0.5, 0.1], [1, 0.02]];

// Round black bezel with four screws around a recessed bowl (SYNTRX II joystick housing).
function paintHousing(m, g) {
    var s = g.squash;
    m.set_source(stops(m.pattern_create_linear(0, g.cy - g.r * s, 0, g.cy + g.r * s), [[0, 0.2], [1, 0.05]]));
    ellipseAt(m, g.cx, g.cy + 1.5, g.r, g.r * s);
    m.fill();
    m.set_source(stops(m.pattern_create_linear(0, g.cy - g.r * s, 0, g.cy + g.r * s), [[0, 0.16], [1, 0.08]]));
    ellipseAt(m, g.cx, g.cy, g.r, g.r * s);
    m.fill();
    m.set_source_rgba(0.04, 0.04, 0.04, 1);
    m.set_line_width(1);
    ellipseAt(m, g.cx, g.cy, g.r * 0.8, g.r * 0.8 * s);
    m.stroke();
    var bowl = g.r * 0.72;
    var p = m.pattern_create_radial(g.cx, g.cy + bowl * s * 0.3, bowl * 0.1, g.cx, g.cy, bowl);
    m.set_source(stops(p, [[0, 0.02], [0.7, 0.05], [1, 0.17]]));
    ellipseAt(m, g.cx, g.cy, bowl, bowl * s);
    m.fill();
    for (var i = 0; i < 4; i++) {
        var angle = Math.PI / 4 + i * Math.PI / 2;
        var screw = project(g, Math.cos(angle) * g.r * 0.9, Math.sin(angle) * g.r * 0.9, 0);
        m.set_source_rgba(0.3, 0.3, 0.3, 1);
        ellipseAt(m, screw[0], screw[1], g.r * 0.05, g.r * 0.05 * s);
        m.fill();
    }
}

/** The housing image for the current size, rendered at HIDPI on the first paint after a resize. */
function housing(g) {
    var w = mgraphics.size[0], h = mgraphics.size[1];
    if (!cache.image || cache.w !== w || cache.h !== h) {
        var off = new MGraphics(Math.ceil(w * HIDPI), Math.ceil(h * HIDPI));
        off.relative_coords = 0;
        off.autofill = 0;
        off.scale(HIDPI, HIDPI);
        paintHousing(off, g);
        cache = { image: new Image(off), w: w, h: h };
    }
    return cache.image;
}

function drawHousing(g) {
    mgraphics.save();
    mgraphics.scale(1 / HIDPI, 1 / HIDPI);
    mgraphics.image_surface_draw(housing(g));
    mgraphics.restore();
}

function paint() {
    var g = geometry();
    var dx = (value[0] - 63.5) / 63.5 * MAX_TILT;
    var dy = (value[1] - 63.5) / 63.5 * MAX_TILT;
    var dz = Math.sqrt(1 - dx * dx - dy * dy);
    var along = function (t) { return project(g, dx * g.len * t, dy * g.len * t, dz * g.len * t); };
    var shadow = project(g, dx * g.r * 0.9, dy * g.r * 0.9, 0);
    var rod = g.r * 0.1, grip = g.r * 0.22;

    drawHousing(g);

    mgraphics.set_source_rgba(0, 0, 0, 0.5);
    ellipseAt(mgraphics, (g.cx + shadow[0]) / 2, (g.cy + shadow[1]) / 2, g.r * 0.22, g.r * 0.22 * g.squash);
    mgraphics.fill();

    var pivot = [g.cx, g.cy];
    mgraphics.set_source(stops(mgraphics.pattern_create_radial(g.cx - rod * 0.6, g.cy - rod * 0.6, 0, g.cx, g.cy, rod),
                               [[0, 1], [0.5, 0.6], [1, 0.15]]));
    ellipseAt(mgraphics, g.cx, g.cy, rod, rod * 0.85);
    mgraphics.fill();
    cylinder(pivot, along(0.4), rod, rod, CHROME);
    var top = along(1);
    cylinder(along(0.35), top, grip * 0.95, grip, GRIP);
    mgraphics.set_source(stops(mgraphics.pattern_create_radial(top[0] - grip * 0.2, top[1] - grip * 0.2, 0, top[0], top[1], grip / 2),
                               [[0, 0.32], [1, 0.04]]));
    ellipseAt(mgraphics, top[0], top[1], grip / 2, grip / 2);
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
    cache.image = null;
    mgraphics.redraw();
}

if (typeof module !== "undefined") module.exports = { setx: setx, sety: sety, center: center, paint: paint,
    onresize: onresize, value: value };
