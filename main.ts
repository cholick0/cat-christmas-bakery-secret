// A Cat Secretly Running a Christmas Bakery
// Deterministic Node-stdlib-only cartoon renderer: SDF shapes painted
// back-to-front with anti-aliased edges, PNG encoded with zlib.
// No external assets, fonts, network, randomness, or clock.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024, H = 1024;
const buf = new Float32Array(W * H * 3);

type Col = [number, number, number];
const C = (hex: string): Col => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const mix = (a: Col, b: Col, t: number): Col => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

function blend(x: number, y: number, col: Col, alpha: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H || alpha <= 0) return;
  const i = (y * W + x) * 3;
  buf[i] += (col[0] - buf[i]) * alpha;
  buf[i + 1] += (col[1] - buf[i + 1]) * alpha;
  buf[i + 2] += (col[2] - buf[i + 2]) * alpha;
}

// Paint a shape given by a signed-distance function over its bounding box.
// colorFn lets a shape carry a gradient / shading of its own.
function paint(
  x0: number, y0: number, x1: number, y1: number,
  sdf: (x: number, y: number) => number,
  color: Col | ((x: number, y: number) => Col),
  alpha = 1,
): void {
  const ix0 = Math.max(0, Math.floor(x0)), iy0 = Math.max(0, Math.floor(y0));
  const ix1 = Math.min(W - 1, Math.ceil(x1)), iy1 = Math.min(H - 1, Math.ceil(y1));
  for (let y = iy0; y <= iy1; y++) {
    for (let x = ix0; x <= ix1; x++) {
      const d = sdf(x + 0.5, y + 0.5);
      const a = Math.min(1, Math.max(0, 0.5 - d)) * alpha;
      if (a > 0) blend(x, y, typeof color === "function" ? color(x, y) : color, a);
    }
  }
}

const ell = (cx: number, cy: number, rx: number, ry: number, rot = 0) =>
  (x: number, y: number): number => {
    let dx = x - cx, dy = y - cy;
    if (rot !== 0) {
      const c = Math.cos(rot), s = Math.sin(rot);
      const tx = dx * c + dy * s; dy = -dx * s + dy * c; dx = tx;
    }
    const k = Math.hypot(dx / rx, dy / ry);
    return (k - 1) * Math.min(rx, ry);
  };

function ellipse(cx: number, cy: number, rx: number, ry: number,
  color: Col | ((x: number, y: number) => Col), rot = 0, alpha = 1): void {
  const r = Math.max(rx, ry) + 2;
  paint(cx - r, cy - r, cx + r, cy + r, ell(cx, cy, rx, ry, rot), color, alpha);
}

const rrectSdf = (cx: number, cy: number, hw: number, hh: number, r: number) =>
  (x: number, y: number): number => {
    const qx = Math.abs(x - cx) - (hw - r), qy = Math.abs(y - cy) - (hh - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
      Math.min(Math.max(qx, qy), 0) - r;
  };

function rrect(cx: number, cy: number, hw: number, hh: number, r: number,
  color: Col | ((x: number, y: number) => Col), alpha = 1): void {
  paint(cx - hw - 2, cy - hh - 2, cx + hw + 2, cy + hh + 2,
    rrectSdf(cx, cy, hw, hh, r), color, alpha);
}

function segDist(x: number, y: number, ax: number, ay: number,
  bx: number, by: number): number {
  const vx = bx - ax, vy = by - ay;
  const t = Math.min(1, Math.max(0,
    ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(x - (ax + vx * t), y - (ay + vy * t));
}

// Thick stroke along a polyline (arms, tail, whiskers, garlands...).
function stroke(pts: [number, number][], width: number,
  color: Col | ((x: number, y: number) => Col), alpha = 1): void {
  const hw = width / 2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    paint(Math.min(ax, bx) - hw - 2, Math.min(ay, by) - hw - 2,
      Math.max(ax, bx) + hw + 2, Math.max(ay, by) + hw + 2,
      (x, y) => segDist(x, y, ax, ay, bx, by) - hw, color, alpha);
  }
  if (pts.length === 1) ellipse(pts[0][0], pts[0][1], hw, hw, color, 0, alpha);
}

function polySdf(pts: [number, number][]): (x: number, y: number) => number {
  return (x, y) => {
    let d = Infinity, inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      d = Math.min(d, segDist(x, y, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    return inside ? -d : d;
  };
}

function poly(pts: [number, number][],
  color: Col | ((x: number, y: number) => Col), alpha = 1): void {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  paint(Math.min(...xs) - 2, Math.min(...ys) - 2,
    Math.max(...xs) + 2, Math.max(...ys) + 2, polySdf(pts), color, alpha);
}

// Outlined shape: paint the grown silhouette dark, then the shape itself.
function outlinedEllipse(cx: number, cy: number, rx: number, ry: number,
  color: Col | ((x: number, y: number) => Col), line: Col, lw = 5, rot = 0): void {
  ellipse(cx, cy, rx + lw, ry + lw, line, rot);
  ellipse(cx, cy, rx, ry, color, rot);
}

function star(cx: number, cy: number, r: number, color: Col, rot = -Math.PI / 2): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.46, a = rot + (i * Math.PI) / 5;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  poly(pts, color);
}

// Deterministic pseudo-random from an integer seed (no Math.random).
function rnd(seed: number): number {
  let n = (seed * 2654435761) >>> 0;
  n ^= n >> 13; n = (n * 1274126177) >>> 0; n ^= n >> 16;
  return (n >>> 0) / 4294967296;
}

// Tiny stroke font for the CLOSED sign (segments on a 4x6 grid).
const GLYPH: Record<string, [number, number, number, number][]> = {
  C: [[4, 1, 1, 0], [1, 0, 0, 2], [0, 2, 0, 4], [0, 4, 1, 6], [1, 6, 4, 5]],
  L: [[0, 0, 0, 6], [0, 6, 4, 6]],
  O: [[1, 0, 3, 0], [3, 0, 4, 2], [4, 2, 4, 4], [4, 4, 3, 6], [3, 6, 1, 6], [1, 6, 0, 4], [0, 4, 0, 2], [0, 2, 1, 0]],
  S: [[4, 1, 1, 0], [1, 0, 0, 2], [0, 2, 4, 4], [4, 4, 3, 6], [3, 6, 0, 5]],
  E: [[4, 0, 0, 0], [0, 0, 0, 6], [0, 6, 4, 6], [0, 3, 3, 3]],
  D: [[0, 0, 0, 6], [0, 0, 2, 0], [2, 0, 4, 2], [4, 2, 4, 4], [4, 4, 2, 6], [2, 6, 0, 6]],
};
function text(str: string, cx: number, cy: number, size: number, color: Col): void {
  const w = size * 0.72, total = str.length * w - size * 0.22;
  let x = cx - total / 2;
  for (const ch of str) {
    for (const [ax, ay, bx, by] of GLYPH[ch] ?? [])
      stroke([[x + ax * size / 6, cy - size / 2 + ay * size / 6],
              [x + bx * size / 6, cy - size / 2 + by * size / 6]],
        Math.max(3, size / 9), color);
    x += w;
  }
}

// ---------- palette ----------
const INK = C("#3a2418");        // warm brown outline
const WALL_TOP = C("#6b3b2a"), WALL_BOT = C("#8a5636");
const NIGHT_TOP = C("#12264d"), NIGHT_BOT = C("#2c5a7c");
const WOOD = C("#7c4a26"), WOOD_D = C("#5d3519"), WOOD_L = C("#a06a38");
const CREAM = C("#fff3d9"), FLOUR = C("#fffaf0");
const ORANGE = C("#f59b3c"), ORANGE_D = C("#d97a24"), ORANGE_L = C("#ffc06a");
const RED = C("#c53b31"), GREEN = C("#2e7d46"), GREEN_D = C("#1f5c33");
const GOLD = C("#f6c453");

// ---------- room ----------
paint(0, 0, W, H, () => -1, (_x, y) => mix(WALL_TOP, WALL_BOT, y / H));
// warm lamplight pool in the middle of the room
ellipse(512, 470, 560, 470, C("#ffbe6e"), 0, 0.16);
ellipse(512, 470, 380, 330, C("#ffd08a"), 0, 0.14);
// floor boards peeking at the very bottom sides
rrect(512, 1006, 512, 26, 0, WOOD_D);

// ---------- window (left): snowy night, nobody about ----------
const winX = 196, winY = 318;
rrect(winX, winY, 138, 218, 64, INK);
rrect(winX, winY, 130, 210, 58, (_x, y) => mix(NIGHT_TOP, NIGHT_BOT, (y - 108) / 420));
// moon + halo
ellipse(258, 196, 58, 58, C("#ffeeb8"), 0, 0.25);
ellipse(258, 196, 34, 34, C("#fff6d8"));
ellipse(244, 186, 7, 7, C("#ecdcab"));
ellipse(268, 210, 5, 5, C("#ecdcab"));
// distant rooftops + lit windows
poly([[72, 470], [72, 408], [128, 372], [184, 408], [184, 470]], C("#1a3358"));
poly([[176, 470], [176, 424], [238, 392], [300, 424], [300, 470]], C("#16294a"));
for (let i = 0; i < 9; i++)
  rrect(96 + (i % 3) * 34, 420 + Math.floor(i / 3) * 20, 5, 7, 2,
    i % 4 === 0 ? C("#ffd98a") : C("#274b74"));
for (let i = 0; i < 6; i++)
  rrect(208 + (i % 3) * 34, 432 + Math.floor(i / 3) * 20, 5, 7, 2,
    i % 3 === 0 ? C("#ffd98a") : C("#274b74"));
// snow ground + falling snow (clipped roughly by staying inside the arch)
ellipse(winX, 524, 124, 30, C("#eaf3fb"));
for (let i = 0; i < 90; i++) {
  const sx = 84 + rnd(i * 3 + 1) * 224, sy = 128 + rnd(i * 3 + 2) * 360;
  if (ell(winX, winY, 124, 204)(sx, sy) < -6)
    ellipse(sx, sy, 2 + rnd(i * 3 + 3) * 2.6, 2 + rnd(i * 3 + 3) * 2.6,
      C("#ffffff"), 0, 0.55 + rnd(i) * 0.45);
}
// window frame bars
rrect(winX, winY, 7, 210, 3, WOOD_D);
rrect(winX, 318, 130, 7, 3, WOOD_D);
rrect(winX, 540, 148, 14, 6, WOOD);
rrect(winX, 540, 148, 5, 3, WOOD_L);
// frost in the corners
ellipse(112, 164, 30, 20, C("#dff0ff"), 0.6, 0.28);
ellipse(292, 486, 28, 18, C("#dff0ff"), 0.6, 0.24);

// (the CLOSED sign hangs on the counter front, drawn later: humans away)

// wreath on the wall between window and cat
(function wreath(cx: number, cy: number, r: number): void {
  ellipse(cx, cy, r, r, GREEN_D);
  ellipse(cx, cy, r - 13, r - 13, GREEN);
  ellipse(cx, cy, r - 26, r - 26, mix(WALL_TOP, WALL_BOT, cy / H));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    ellipse(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12), 5, 5,
      i % 3 === 0 ? GOLD : RED);
  }
  poly([[cx, cy + r - 6], [cx - 20, cy + r + 16], [cx - 4, cy + r + 20]], RED);
  poly([[cx, cy + r - 6], [cx + 20, cy + r + 16], [cx + 4, cy + r + 20]], RED);
  ellipse(cx, cy + r - 4, 7, 7, C("#a02c24"));
})(368, 156, 46);

// ---------- brick oven (right): fires going ----------
const ovX = 830;
rrect(ovX, 452, 148, 252, 26, INK);
rrect(ovX, 452, 140, 244, 22, (_x, y) => mix(C("#a85a3e"), C("#8a4430"), (y - 208) / 488));
// brick courses
for (let row = 0; row < 12; row++) {
  const y = 238 + row * 38;
  stroke([[ovX - 132, y], [ovX + 132, y]], 3, C("#74382a"), 0.55);
  for (let i = 0; i < 4; i++) {
    const x = ovX - 99 + i * 66 + (row % 2) * 33;
    if (x < ovX + 128) stroke([[x, y], [x, y + 36]], 3, C("#74382a"), 0.45);
  }
}
// chimney pipe with a curl of smoke
rrect(ovX + 78, 168, 24, 52, 8, C("#4c4a52"));
rrect(ovX + 78, 118, 32, 10, 5, C("#3a3840"));
ellipse(ovX + 84, 88, 16, 12, C("#e8e2d8"), 0, 0.75);
ellipse(ovX + 104, 62, 22, 15, C("#e8e2d8"), 0, 0.55);
ellipse(ovX + 132, 38, 28, 17, C("#e8e2d8"), 0, 0.35);
// arched fire mouth
rrect(ovX, 486, 96, 118, 46, INK);
rrect(ovX, 486, 88, 110, 42, (_x, y) => mix(C("#5a1f0d"), C("#93380f"), (y - 376) / 220));
ellipse(ovX, 528, 78, 68, C("#ff9a3c"), 0, 0.22);
// flames
for (const [fx, fh, fc] of [[-48, 96, "#ff7a26"], [-16, 138, "#ffa63c"],
  [16, 118, "#ff8a2e"], [48, 84, "#ffb84e"]] as [number, number, string][]) {
  poly([[ovX + fx - 24, 574], [ovX + fx, 574 - fh], [ovX + fx + 24, 574]], C(fc));
  poly([[ovX + fx - 12, 574], [ovX + fx, 574 - fh * 0.58], [ovX + fx + 12, 574]],
    C("#ffe08a"));
}
// logs + embers
stroke([[ovX - 56, 578], [ovX + 40, 566]], 15, C("#4a2a16"));
stroke([[ovX - 36, 566], [ovX + 58, 580]], 14, C("#5d3519"));
for (let i = 0; i < 12; i++)
  ellipse(ovX - 62 + rnd(i * 7) * 124, 584 + rnd(i * 7 + 1) * 12, 4, 3,
    i % 2 ? GOLD : C("#ff7a26"));
// oven shelf with loaves above the mouth
rrect(ovX, 352, 128, 10, 5, WOOD_D);
for (const lx of [-84, -28, 30, 86]) {
  outlinedEllipse(ovX + lx, 332, 26, 17, C("#d99a4e"), INK, 3);
  stroke([[ovX + lx - 12, 324], [ovX + lx - 4, 318]], 3, C("#b87a34"));
  stroke([[ovX + lx + 2, 322], [ovX + lx + 10, 316]], 3, C("#b87a34"));
}
// thermometer dial on the brick beside the fire mouth
ellipse(ovX - 114, 478, 16, 16, INK);
ellipse(ovX - 114, 478, 13, 13, CREAM);
stroke([[ovX - 114, 478], [ovX - 105, 468]], 3, RED);
ellipse(ovX - 114, 478, 3, 3, INK);

// ---------- garland + string lights across the top ----------
function garland(x0: number, x1: number, y: number, sag: number, seed: number): void {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    pts.push([x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI) * sag]);
  }
  stroke(pts, 13, GREEN_D);
  stroke(pts.map(([x, yy]) => [x, yy - 3] as [number, number]), 7, GREEN);
  const bulbCols = ["#ffd166", "#ef6461", "#7fd08c", "#7fc8f8", "#f6a6d8"];
  for (let i = 1; i < 12; i++) {
    const t = i / 12;
    const bx = x0 + (x1 - x0) * t, by = y + Math.sin(t * Math.PI) * sag + 12;
    ellipse(bx, by, 13, 13, C(bulbCols[(i + seed) % 5]), 0, 0.28);
    ellipse(bx, by, 6, 7.5, C(bulbCols[(i + seed) % 5]));
    ellipse(bx - 2, by - 3, 2, 2, C("#ffffff"), 0, 0.8);
  }
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.5) / 7;
    ellipse(x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI) * sag - 4, 4.5, 4.5,
      i % 2 ? RED : GOLD);
  }
}
garland(-10, 350, 44, 66, 0);
garland(340, 690, 30, 74, 2);
garland(680, 1034, 44, 62, 4);

// ---------- shelf behind the cat: jars, gingerbread, candy ----------
rrect(512, 238, 150, 9, 4, WOOD_D);
for (const [jx, jc] of [[404, "#c53b31"], [448, "#f6c453"], [584, "#7fc8f8"],
  [628, "#ef6461"]] as [number, string][]) {
  rrect(jx, 202, 17, 28, 7, C("#e9f2f2"), 0.85);
  ellipse(jx, 214, 12, 15, C(jc), 0, 0.85);
  rrect(jx, 172, 19, 7, 3, WOOD);
}
// gingerbread house on the shelf, centre-left
(function gingerHouse(cx: number, cy: number, s: number): void {
  poly([[cx - 44 * s, cy], [cx + 44 * s, cy], [cx + 44 * s, cy - 52 * s],
        [cx - 44 * s, cy - 52 * s]], C("#9a5a2e"));
  poly([[cx - 54 * s, cy - 48 * s], [cx, cy - 92 * s], [cx + 54 * s, cy - 48 * s]],
    C("#7c4520"));
  poly([[cx - 54 * s, cy - 48 * s], [cx, cy - 92 * s], [cx + 54 * s, cy - 48 * s]],
    FLOUR, 0.0);
  stroke([[cx - 54 * s, cy - 48 * s], [cx, cy - 92 * s], [cx + 54 * s, cy - 48 * s]],
    9 * s, FLOUR);
  rrect(cx, cy - 20 * s, 12 * s, 20 * s, 6 * s, C("#5d3519"));
  ellipse(cx, cy - 26 * s, 3 * s, 3 * s, GOLD);
  for (const wx of [-28, 28]) {
    rrect(cx + wx * s, cy - 32 * s, 10 * s, 10 * s, 3 * s, C("#ffd98a"));
    stroke([[cx + wx * s - 10 * s, cy - 32 * s], [cx + wx * s + 10 * s, cy - 32 * s]],
      2.5 * s, C("#7c4520"));
  }
  for (let i = 0; i < 5; i++)
    ellipse(cx - 36 * s + i * 18 * s, cy - 56 * s - Math.abs(i - 2) * -6 * s,
      4 * s, 4 * s, [RED, GREEN, GOLD, C("#ef6461"), C("#7fc8f8")][i]);
})(138, 528, 0.8);
// cake stand on the shelf where the house was, cherries on top
stroke([[512, 230], [512, 208]], 7, C("#c8ccd4"));
ellipse(512, 232, 34, 7, C("#c8ccd4"));
rrect(512, 192, 46, 18, 7, C("#fdf6e9"));
rrect(512, 178, 38, 12, 6, C("#f2a7b8"));
for (const cx3 of [-26, 0, 26]) {
  ellipse(512 + cx3, 164, 7, 7, RED);
  ellipse(512 + cx3 - 2, 161, 2.4, 2.4, C("#ffffff"), 0, 0.85);
}

// ---------- THE CAT (centre, caught in charge) ----------
const catX = 512;
// tail curling up on the right, striped, tip flicking
const tailPts: [number, number][] = [];
for (let i = 0; i <= 20; i++) {
  const t = i / 20, a = -0.4 - t * 2.5;
  tailPts.push([catX + 196 + Math.sin(t * 2.6) * 44 + t * 34,
    700 - t * 316 + Math.cos(a) * 8]);
}
stroke(tailPts, 46, INK);
stroke(tailPts, 36, ORANGE);
for (let i = 3; i < 20; i += 4) {
  const [tx, ty] = tailPts[i];
  ellipse(tx, ty, 19, 9, ORANGE_D, 0.7);
}
ellipse(tailPts[20][0], tailPts[20][1], 16, 16, ORANGE_L);
ellipse(tailPts[19][0], tailPts[19][1], 18, 9, ORANGE_D, 0.7);

// body (behind the counter, apron over it)
outlinedEllipse(catX, 668, 152, 168, (_x, y) =>
  mix(ORANGE_L, ORANGE, Math.min(1, Math.max(0, (y - 520) / 300))), INK, 6);
ellipse(catX, 700, 96, 118, C("#ffe3b3")); // belly patch
// apron
poly([[catX - 88, 586], [catX + 88, 586], [catX + 104, 760], [catX - 104, 760]],
  C("#fdf6e9"));
poly([[catX - 88, 586], [catX + 88, 586], [catX + 104, 760], [catX - 104, 760]],
  INK, 0);
stroke([[catX - 88, 586], [catX - 104, 760]], 5, C("#d8c9a8"));
stroke([[catX + 88, 586], [catX + 104, 760]], 5, C("#d8c9a8"));
rrect(catX, 580, 92, 12, 6, RED); // apron waistband ribbon
ellipse(catX, 580, 13, 13, C("#a02c24"));
poly([[catX - 8, 580], [catX - 44, 562], [catX - 40, 592]], RED);
poly([[catX + 8, 580], [catX + 44, 562], [catX + 40, 592]], RED);
// little tree embroidered on the apron pocket
rrect(catX, 648, 52, 42, 8, C("#f3e7cd"));
poly([[catX, 614], [catX - 24, 654], [catX + 24, 654]], GREEN);
poly([[catX, 628], [catX - 19, 660], [catX + 19, 660]], GREEN_D);
star(catX, 612, 9, GOLD);
ellipse(catX - 10, 644, 4, 4, RED); ellipse(catX + 11, 650, 4, 4, GOLD);

// left arm raised, balancing a tray of gingerbread folk
stroke([[catX - 118, 612], [catX - 196, 540], [catX - 232, 472]], 58, INK);
stroke([[catX - 118, 612], [catX - 196, 540], [catX - 232, 472]], 46, ORANGE);
ellipse(catX - 232, 466, 27, 24, ORANGE);
ellipse(catX - 232, 466, 27, 24, INK, 0, 0);
for (let i = -1; i <= 1; i++)
  stroke([[catX - 232 + i * 13, 448], [catX - 232 + i * 13, 458]], 3, ORANGE_D);
// tray
ellipse(catX - 238, 440, 104, 17, INK);
ellipse(catX - 238, 436, 100, 15, C("#c8ccd4"));
ellipse(catX - 238, 433, 88, 11, C("#e6e9ee"));
// gingerbread folk standing on the tray
function gingerMan(cx: number, cy: number, s: number, icing: Col): void {
  const body = C("#a8642f");
  stroke([[cx, cy - 34 * s], [cx, cy + 6 * s]], 26 * s, body);
  stroke([[cx - 24 * s, cy - 22 * s], [cx + 24 * s, cy - 22 * s]], 13 * s, body);
  stroke([[cx, cy + 4 * s], [cx - 15 * s, cy + 30 * s]], 13 * s, body);
  stroke([[cx, cy + 4 * s], [cx + 15 * s, cy + 30 * s]], 13 * s, body);
  ellipse(cx, cy - 46 * s, 15 * s, 15 * s, body);
  ellipse(cx - 5 * s, cy - 49 * s, 2.4 * s, 2.4 * s, FLOUR);
  ellipse(cx + 5 * s, cy - 49 * s, 2.4 * s, 2.4 * s, FLOUR);
  stroke([[cx - 5 * s, cy - 40 * s], [cx, cy - 37 * s], [cx + 5 * s, cy - 40 * s]],
    2.4 * s, FLOUR);
  ellipse(cx, cy - 26 * s, 3.4 * s, 3.4 * s, icing);
  ellipse(cx, cy - 13 * s, 3.4 * s, 3.4 * s, icing);
  ellipse(cx, cy, 3.4 * s, 3.4 * s, icing);
}
gingerMan(catX - 300, 392, 0.92, RED);
gingerMan(catX - 238, 386, 1.05, GREEN);
gingerMan(catX - 176, 392, 0.92, GOLD);
// steam curls over the tray
for (const sx of [-292, -238, -184]) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push([catX + sx + Math.sin(t * 6.2) * 9, 330 - t * 56]);
  }
  stroke(pts, 5, C("#ffffff"), 0.5);
}

// right arm up, wooden spoon raised mid-stir, flour dust falling
stroke([[catX + 118, 612], [catX + 200, 548], [catX + 228, 470]], 58, INK);
stroke([[catX + 118, 612], [catX + 200, 548], [catX + 228, 470]], 46, ORANGE);
stroke([[catX + 232, 474], [catX + 292, 372]], 14, INK); // spoon handle
stroke([[catX + 232, 474], [catX + 292, 372]], 9, WOOD_L);
outlinedEllipse(catX + 302, 348, 24, 33, WOOD_L, INK, 4, 0.42);
ellipse(catX + 302, 348, 14, 22, C("#c08a4c"), 0.42);
ellipse(catX + 296, 338, 8, 11, FLOUR, 0.42, 0.85); // batter/flour on spoon
ellipse(catX + 228, 466, 27, 24, ORANGE); // paw gripping
for (let i = -1; i <= 1; i++)
  stroke([[catX + 228 + i * 13, 448], [catX + 228 + i * 13, 458]], 3, ORANGE_D);
// flour dust sprinkling from the spoon
for (let i = 0; i < 26; i++) {
  const fx = catX + 236 + rnd(i * 11) * 76, fy = 392 + rnd(i * 11 + 1) * 130;
  ellipse(fx, fy, 2.6, 2.6, FLOUR, 0, 0.85);
}

// head: big, round, caught-in-the-act face looking straight at us
const headY = 442;
outlinedEllipse(catX, headY, 158, 138, (_x, y) =>
  mix(ORANGE_L, ORANGE, Math.min(1, Math.max(0, (y - 320) / 260))), INK, 6);
// ears, tipped slightly back (guilty), pink inners
for (const s of [-1, 1]) {
  poly([[catX + s * 66, headY - 104], [catX + s * 150, headY - 196],
        [catX + s * 158, headY - 66]], INK);
  poly([[catX + s * 76, headY - 102], [catX + s * 142, headY - 182],
        [catX + s * 146, headY - 74]], ORANGE);
  poly([[catX + s * 92, headY - 104], [catX + s * 132, headY - 158],
        [catX + s * 134, headY - 88]], C("#ffb3a7"));
}
// forehead + cheek stripes
const stripes: [number, number, number][] = [[-52, -104, 0.35], [0, -116, 0],
  [52, -104, -0.35], [-128, -6, 1.2], [128, -6, -1.2], [-122, 34, 1.35],
  [122, 34, -1.35]];
for (const [sx, sy, r] of stripes)
  ellipse(catX + sx, headY + sy, 9, 26, ORANGE_D, r, 0.85);
// muzzle
ellipse(catX, headY + 66, 76, 52, C("#ffe9c4"));
// wide guilty eyes, pupils small, brows raised
for (const s of [-1, 1]) {
  outlinedEllipse(catX + s * 58, headY - 8, 33, 39, C("#ffffff"), INK, 4);
  ellipse(catX + s * 58, headY - 4, 19, 25, C("#3f7d4e"));
  ellipse(catX + s * 58, headY - 4, 8.5, 17, C("#1c1410"));
  ellipse(catX + s * 50, headY - 20, 6.5, 6.5, C("#ffffff"));
  ellipse(catX + s * 66, headY + 8, 3.4, 3.4, C("#ffffff"), 0, 0.9);
  // raised worried brow
  stroke([[catX + s * 26, headY - 66], [catX + s * 58, headY - 78],
          [catX + s * 90, headY - 64]], 7, ORANGE_D);
}
// nose + small "o" mouth of a cat caught red-pawed
poly([[catX - 17, headY + 42], [catX + 17, headY + 42], [catX, headY + 60]],
  C("#e56b7a"));
stroke([[catX, headY + 60], [catX, headY + 70]], 4, INK);
ellipse(catX, headY + 84, 13, 15, C("#7a2e2e"));
ellipse(catX, headY + 90, 8, 7, C("#e58a94"));
// whiskers, fanned stiff with surprise
for (const s of [-1, 1])
  for (let i = 0; i < 3; i++)
    stroke([[catX + s * 62, headY + 52 + i * 13],
            [catX + s * 176, headY + 30 + i * 26]], 3.6, C("#fff8ea"), 0.95);
// blush + a smudge of flour on one cheek and the nose
ellipse(catX - 108, headY + 52, 24, 14, C("#f49a7a"), 0, 0.55);
ellipse(catX + 108, headY + 52, 24, 14, C("#f49a7a"), 0, 0.55);
ellipse(catX + 96, headY + 30, 20, 12, FLOUR, 0.5, 0.8);
ellipse(catX + 6, headY + 40, 9, 5, FLOUR, 0.3, 0.85);

// baker's hat, slightly askew, flour-dusted
(function hat(cx: number, cy: number): void {
  const tilt = -0.07, c = Math.cos(tilt), s = Math.sin(tilt);
  const P = (x: number, y: number): [number, number] =>
    [cx + x * c - y * s, cy + x * s + y * c];
  ellipse(...P(-58, -34), 52, 46, INK, tilt);
  ellipse(...P(0, -58), 62, 56, INK, tilt);
  ellipse(...P(58, -34), 52, 46, INK, tilt);
  ellipse(...P(-58, -36), 46, 40, C("#fdfaf2"), tilt);
  ellipse(...P(0, -60), 56, 50, C("#ffffff"), tilt);
  ellipse(...P(58, -36), 46, 40, C("#fdfaf2"), tilt);
  ellipse(...P(-18, -78), 30, 18, C("#ffffff"), tilt, 0.9);
  poly([P(-92, 6), P(92, 6), P(88, 44), P(-88, 44)], INK);
  poly([P(-86, 10), P(86, 10), P(82, 40), P(-82, 40)], C("#f4ecd9"));
  stroke([P(-70, 14), P(-68, 36)], 4, C("#ddd0b2"));
  stroke([P(0, 14), P(0, 36)], 4, C("#ddd0b2"));
  stroke([P(70, 14), P(68, 36)], 4, C("#ddd0b2"));
  // holly sprig tucked in the band
  ellipse(...P(74, 16), 13, 7, GREEN, 0.7);
  ellipse(...P(86, 24), 13, 7, GREEN_D, -0.4);
  ellipse(...P(78, 26), 5.5, 5.5, RED);
  ellipse(...P(88, 16), 5, 5, RED);
})(catX - 6, headY - 118);

// ---------- counter (foreground) ----------
poly([[0, 724], [1024, 724], [1024, 1024], [0, 1024]], WOOD_D);
poly([[0, 724], [1024, 724], [1024, 1024], [0, 1024]],
  (_x, y) => mix(WOOD, WOOD_D, (y - 724) / 300));
// plank seams on the counter front
for (let i = 0; i < 7; i++)
  stroke([[40 + i * 150, 742], [40 + i * 150, 1024]], 4, WOOD_D, 0.6);
// counter top slab with perspective lip
poly([[0, 692], [1024, 692], [1024, 738], [0, 738]], WOOD_L);
poly([[0, 692], [1024, 692], [1024, 712], [0, 712]], C("#b57f45"));
stroke([[0, 738], [1024, 738]], 5, INK, 0.7);

// flour dusting across the counter top + paw prints in it
for (let i = 0; i < 46; i++) {
  const fx = 30 + rnd(i * 13 + 2) * 964, fy = 694 + rnd(i * 13 + 3) * 36;
  ellipse(fx, fy, 16 + rnd(i * 13 + 4) * 34, 4 + rnd(i * 13 + 5) * 5,
    FLOUR, 0, 0.5 + rnd(i) * 0.4);
}
function pawPrint(cx: number, cy: number, s: number, rot: number): void {
  ellipse(cx, cy, 13 * s, 10 * s, C("#cdb287"), rot, 0.95);
  for (let i = 0; i < 4; i++) {
    const a = rot + (i - 1.5) * 0.55 - Math.PI / 2;
    ellipse(cx + Math.cos(a) * 17 * s, cy + Math.sin(a) * 14 * s,
      5 * s, 6.5 * s, C("#cdb287"), a, 0.95);
  }
}
ellipse(548, 714, 38, 9, FLOUR, 0, 0.7);
ellipse(648, 718, 38, 9, FLOUR, 0, 0.7);
pawPrint(548, 714, 1.25, 0.4);
pawPrint(648, 718, 1.25, -0.3);

// on the counter, left: mixing bowl with dough + rolling pin
poly([[210, 682], [334, 682], [312, 720], [232, 720]], INK);
poly([[216, 684], [328, 684], [308, 716], [236, 716]], C("#b8433a"));
ellipse(272, 682, 62, 19, C("#8f2f28"));
ellipse(272, 679, 58, 17, C("#f7e8c8"));
ellipse(254, 671, 30, 15, C("#f3d9a4"));
ellipse(296, 667, 21, 12, C("#f7e2b2"));
stroke([[308, 664], [348, 620]], 11, WOOD); // spoon resting in bowl
ellipse(354, 612, 13, 17, WOOD_L, 0.6);
stroke([[366, 720], [486, 712]], 25, INK); // rolling pin
stroke([[366, 720], [486, 712]], 18, C("#d9a86a"));
stroke([[342, 721], [368, 720]], 11, WOOD);
stroke([[484, 712], [510, 711]], 11, WOOD);
ellipse(426, 713, 42, 6, FLOUR, 0, 0.55); // flour on the pin

// flour sack, spilling, left of the cat
poly([[88, 702], [100, 622], [172, 614], [188, 702]], INK);
poly([[95, 698], [106, 626], [166, 618], [181, 698]], C("#e8d9b8"));
poly([[106, 626], [166, 618], [162, 646], [110, 652]], C("#d9c69c"));
stroke([[104, 648], [164, 640]], 5, RED);
ellipse(136, 622, 32, 11, FLOUR);
ellipse(139, 672, 24, 20, C("#f7ecd2"));
star(139, 672, 13, RED);
ellipse(196, 700, 34, 8, FLOUR, 0, 0.9);

// right of the cat: tray of mince pies + jar of candy canes
ellipse(856, 706, 104, 18, INK);
ellipse(856, 702, 100, 16, C("#c8ccd4"));
for (const px of [-64, -22, 22, 64]) {
  outlinedEllipse(856 + px, 688, 24, 15, C("#d99a4e"), INK, 3);
  star(856 + px, 684, 9, C("#b87a34"));
}
for (const sx of [812, 856, 900]) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push([sx + Math.sin(t * 6.2) * 8, 662 - t * 48]);
  }
  stroke(pts, 5, C("#ffffff"), 0.45);
}
// candy cane jar
rrect(952, 668, 32, 42, 10, C("#e9f2f2"), 0.8);
for (const [cx2, lean] of [[936, -0.22], [954, 0.02], [970, 0.24]] as [number, number][]) {
  const top: [number, number] = [cx2 + lean * 60, 588];
  stroke([[cx2, 668], top], 13, FLOUR);
  for (let i = 0; i < 5; i++) {
    const t = i / 5;
    ellipse(cx2 + (top[0] - cx2) * t, 668 + (top[1] - 668) * t, 7, 4.5, RED, lean);
  }
  stroke([top, [top[0] + 20, top[1] + 4], [top[0] + 22, top[1] + 22]], 13, FLOUR);
  ellipse(top[0] + 12, top[1] + 2, 6, 4, RED, 0.4);
}
rrect(952, 700, 34, 8, 4, C("#c8ccd4"));

// cookie cutters scattered in the flour (star + tree)
star(196, 720, 16, C("#9aa2ae"));
star(196, 720, 11, FLOUR);
poly([[730, 704], [713, 729], [747, 729]], C("#9aa2ae"));
poly([[730, 710], [719, 727], [741, 727]], FLOUR);

// stockings + garland along the counter front
garland(-10, 1034, 762, 34, 1);
function stocking(cx: number, cy: number, col: Col): void {
  stroke([[cx, cy], [cx, cy + 62], [cx + 30, cy + 82]], 40, INK);
  stroke([[cx, cy], [cx, cy + 62], [cx + 30, cy + 82]], 31, col);
  rrect(cx, cy - 4, 22, 12, 6, FLOUR);
  ellipse(cx + 34, cy + 84, 15, 13, FLOUR);
  ellipse(cx, cy + 34, 6, 6, GOLD);
  ellipse(cx, cy + 54, 5, 5, FLOUR, 0, 0.9);
}
stocking(150, 806, RED);
stocking(872, 806, GREEN);
// CLOSED sign flipped on the counter front, hanging crooked: nobody is in
stroke([[252, 792], [306, 842]], 4, INK);
stroke([[438, 792], [388, 842]], 4, INK);
poly([[228, 850], [462, 836], [468, 934], [234, 948]], INK);
poly([[237, 857], [453, 844], [458, 926], [243, 939]], C("#f7e3b8"));
text("CLOSED", 348, 892, 52, RED);
star(258, 922, 9, GOLD);
star(440, 862, 9, GOLD);
// little tree at the counter's right end
(function tree(cx: number, cy: number): void {
  rrect(cx, cy + 66, 16, 14, 4, WOOD_D);
  poly([[cx, cy - 96], [cx - 44, cy - 18], [cx + 44, cy - 18]], GREEN_D);
  poly([[cx, cy - 66], [cx - 54, cy + 24], [cx + 54, cy + 24]], GREEN);
  poly([[cx, cy - 30], [cx - 62, cy + 62], [cx + 62, cy + 62]], GREEN_D);
  star(cx, cy - 104, 13, GOLD);
  const cols = [RED, GOLD, C("#7fc8f8"), C("#ef6461")];
  for (let i = 0; i < 12; i++) {
    const t = rnd(i * 17 + 5), yy = cy - 70 + t * 118;
    const spread = 12 + t * 44;
    ellipse(cx + (rnd(i * 17 + 6) * 2 - 1) * spread, yy, 5.5, 5.5, cols[i % 4]);
  }
  stroke([[cx - 34, cy - 40], [cx, cy - 22], [cx + 36, cy - 44]], 4, GOLD, 0.85);
  stroke([[cx - 46, cy + 8], [cx, cy + 28], [cx + 48, cy + 4]], 4, GOLD, 0.85);
})(700, 900);
// gifts by the tree
rrect(806, 964, 40, 34, 5, RED);
rrect(806, 964, 8, 34, 3, GOLD); rrect(806, 964, 40, 8, 3, GOLD);
rrect(604, 978, 32, 26, 5, GREEN);
rrect(604, 978, 7, 26, 3, CREAM); rrect(604, 978, 32, 7, 3, CREAM);
// nobody around — just a dropped wooden spoon and floury paw prints
stroke([[120, 956], [206, 984]], 13, WOOD);
ellipse(224, 989, 24, 16, WOOD_L, 0.5);
ellipse(224, 989, 15, 9, C("#c08a4c"), 0.5);
pawPrint(486, 962, 1.0, 0.5);
pawPrint(548, 990, 1.0, -0.2);

// warm glow from oven + soft vignette to finish
ellipse(830, 500, 300, 300, C("#ff9a3c"), 0, 0.10);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - 512, y - 492) / 770;
    const t = Math.min(0.36, Math.max(0, (d - 0.6) * 0.6));
    if (t > 0) blend(x, y, C("#1d0f08"), t);
  }
}

// ---------- PNG encode (zlib, stdlib only) ----------
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++)
    c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    const si = (y * W + x) * 3, di = y * (1 + W * 3) + 1 + x * 3;
    raw[di] = Math.max(0, Math.min(255, Math.round(buf[si])));
    raw[di + 1] = Math.max(0, Math.min(255, Math.round(buf[si + 1])));
    raw[di + 2] = Math.max(0, Math.min(255, Math.round(buf[si + 2])));
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outDir = process.env.OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${png.length} bytes)`);
