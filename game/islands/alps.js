// The Alps: a little snowboarding hill with a piste, a chalet and a chairlift.
//
// Everything hangs off two curves:
//   - the PISTE centreline: the terrain is graded to it, the snow ribbon is laid
//     on it and the snowboarders ride exactly on that ribbon;
//   - the lift LOOP: the cable is drawn from it and the chairs hang from it.
//
// Each snowboarder belongs to one chair. While they ride down, their chair
// travels down empty; they meet again in the bottom station and go up together.
// So everything repeats with one period and there is no seam to hide.

import * as THREE from 'three';
import { C, mat, mesh, box, cyl, cone, ball, group, place, rng, coastline, pine, bake } from '../lib/kit.js';

const RADIUS = 34;
const MEADOW = 2.3;          // height of the flat green land

// The whole island is modelled with the lift running along z, then turned by
// this much about the vertical so the lift and the piste are seen diagonally.
const TURN = -Math.PI / 6;

// Peaks: position, height above the meadow, foot radius, and ridge phases.
const PEAKS = [
    { x: 2, z: -10, h: 28, r: 25, p: 1.25, a: 0.4, b: 1.0 },
    { x: 9, z: -12.5, h: 21.5, r: 15, p: 1.05, a: 1.7, b: 0.6 },
    { x: -6, z: -13, h: 20.5, r: 14, p: 1.05, a: 3.0, b: 2.0 },
    { x: -15.5, z: -8, h: 19, r: 15.5, p: 1.1, a: 2.0, b: 0.2 },
    { x: 17, z: -7, h: 16, r: 14.5, p: 1.1, a: 1.1, b: 2.6 },
    { x: -19, z: 5, h: 7.5, r: 9.5, p: 1.05, a: 0.3, b: 4.0 },
];

// Chairlift
const LIFT_X = -7;           // centre line of the lift
const LIFT_HALF = 1.7;       // half the gap between the up and down cables
const LIFT_Z0 = 20;          // bottom wheel
const LIFT_Z1 = -4.5;        // top wheel
const TOWERS_Z = [14.4, 8.4, 3, -0.6];
const CHAIRS = 10;
const PERIOD = 44;           // seconds for one full round trip

// Piste: from the top of the up cable to the bottom of it.
const PISTE = [
    [LIFT_X + LIFT_HALF, LIFT_Z1], [-1.2, -4.7], [3.8, -3.3], [7.4, 0.2], [7.4, 4.6], [3.8, 8.2],
    [1, 11.6], [2.4, 15.2], [5, 18.6], [2.8, 22], [-1.6, 22.4], [LIFT_X + LIFT_HALF, LIFT_Z0],
];
const PISTE_HALF = 2.5;      // half width of the groomed snow
const PISTE_LIFT = 0.35;     // the snow lies this far above the graded ground

const CHALET = { x: 14, z: 13.6, ry: 0.22 };

// Cows in the meadow: x, z, heading.
const COWS = [[22.5, 6.5, 2.2], [21, 9.5, -0.6], [-15.1, 18.5, 1.1], [-17.1, 15.4, -1.9]];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, f) => a + (b - a) * f;
const smooth = (a, b, v) => { const f = clamp((v - a) / (b - a), 0, 1); return f * f * (3 - 2 * f); };

// ---------------------------------------------------------------------------
// Shape of the land
// ---------------------------------------------------------------------------
function naturalHeight(x, z) {
    let h = 0;
    for (const k of PEAKS) {
        const dx = x - k.x, dz = z - k.z;
        const th = Math.atan2(dz, dx);
        const r = k.r * (1 + 0.12 * Math.cos(3 * th + k.a) + 0.07 * Math.cos(5 * th + k.b));
        const q = Math.hypot(dx, dz) / r;
        if (q < 1) h = Math.max(h, k.h * Math.pow(1 - q, k.p));
    }
    // ease down to the meadow before the shore
    return MEADOW + h * clamp((RADIUS * 0.77 - Math.hypot(x, z)) / 9, 0, 1);
}

// The piste as a list of evenly spaced cross-sections { x, z, y, nx, nz, half }.
function layPiste() {
    const curve = new THREE.CatmullRomCurve3(PISTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    const n = 140;
    // running average that leaves both ends where they are
    const soften = (list, reach, passes) => {
        for (let pass = 0; pass < passes; pass++) {
            list = list.map((_, i) => {
                const w = Math.min(reach, i, n - i);
                let sum = 0;
                for (let k = -w; k <= w; k++) sum += list[i + k];
                return sum / (2 * w + 1);
            });
        }
        return list;
    };
    const pts = curve.getSpacedPoints(n);
    const xs = soften(pts.map((p) => p.x), 6, 3), zs = soften(pts.map((p) => p.z), 6, 3);
    pts.forEach((p, i) => p.set(xs[i], 0, zs[i]));
    let raw = pts.map((p) => naturalHeight(p.x, p.z));
    for (let i = n - 1; i >= 0; i--) raw[i] = Math.max(raw[i], i < n ? raw[i + 1] : 0);
    for (let i = 0; i < 8; i++) raw[i] = raw[8]; // level ground to step off the lift
    raw = soften(raw, 10, 3);
    const rows = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const ends = Math.min(i, n - i);
        return { x: p.x, z: p.z, y: raw[i], nx: (b.z - a.z) / len, nz: -(b.x - a.x) / len, half: PISTE_HALF * lerp(0.72, 1, smooth(0, 15, ends)) };
    });
    return rows;
}

function nearestOnPiste(rows, x, z) {
    let best = Infinity, y = 0;
    for (let i = 0; i < rows.length - 1; i++) {
        const a = rows[i], b = rows[i + 1];
        const ex = b.x - a.x, ez = b.z - a.z;
        const f = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez), 0, 1);
        const d = Math.hypot(x - a.x - ex * f, z - a.z - ez * f);
        if (d < best) { best = d; y = lerp(a.y, b.y, f); }
    }
    return { d: best, y };
}

// Height of the land once the piste and the lift stations are dug into it.
function gradedHeight(rows, x, z) {
    let h = naturalHeight(x, z);
    const near = nearestOnPiste(rows, x, z);
    h = lerp(near.y, h, smooth(PISTE_HALF + 0.7, PISTE_HALF + 4.2, near.d));
    for (const [pz, py] of [[LIFT_Z0, rows[rows.length - 1].y], [LIFT_Z1, rows[0].y]]) {
        const d = Math.hypot(x - LIFT_X, z - pz);
        h = lerp(py, h, smooth(4.2, 7.4, d));
    }
    return h;
}

// ---------------------------------------------------------------------------
// Delaunay triangulation (Bowyer-Watson) of points { x, z }. Returns index triples.
// ---------------------------------------------------------------------------
function triangulate(points) {
    const n = points.length;
    const p = points.concat([{ x: -900, z: -700 }, { x: 900, z: -700 }, { x: 0, z: 1100 }]);
    const circle = (a, b, c) => {
        const A = p[a], bx = p[b].x - A.x, bz = p[b].z - A.z, cx = p[c].x - A.x, cz = p[c].z - A.z;
        const d = 2 * (bx * cz - bz * cx);
        const b2 = bx * bx + bz * bz, c2 = cx * cx + cz * cz;
        const ux = (cz * b2 - bz * c2) / d, uz = (bx * c2 - cx * b2) / d;
        return { a, b, c, x: A.x + ux, z: A.z + uz, r2: ux * ux + uz * uz };
    };
    let tris = [circle(n, n + 1, n + 2)];
    for (let i = 0; i < n; i++) {
        const { x, z } = p[i];
        const edges = new Map(), keep = [];
        for (const t of tris) {
            if ((x - t.x) ** 2 + (z - t.z) ** 2 >= t.r2) { keep.push(t); continue; }
            for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
                const key = u < v ? u * 1e5 + v : v * 1e5 + u;
                if (edges.has(key)) edges.delete(key); else edges.set(key, [u, v]);
            }
        }
        for (const [u, v] of edges.values()) keep.push(circle(u, v, i));
        tris = keep;
    }
    return tris.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [t.a, t.b, t.c]);
}

// Barycentric helpers: is (x, z) inside triangle t, and how high is t there?
const bary = [0, 0, 0];
function weigh(p, [a, b, c], x, z) {
    const A = p[a], B = p[b], D = p[c];
    const d = (B.z - D.z) * (A.x - D.x) + (D.x - B.x) * (A.z - D.z);
    bary[0] = ((B.z - D.z) * (x - D.x) + (D.x - B.x) * (z - D.z)) / d;
    bary[1] = ((D.z - A.z) * (x - D.x) + (A.x - D.x) * (z - D.z)) / d;
    bary[2] = 1 - bary[0] - bary[1];
    return bary;
}
const inside = (p, t, x, z) => { const w = weigh(p, t, x, z); return w[0] >= -1e-6 && w[1] >= -1e-6 && w[2] >= -1e-6; };
const heightIn = (p, t, x, z) => { const w = weigh(p, t, x, z); return w[0] * p[t[0]].y + w[1] * p[t[1]].y + w[2] * p[t[2]].y; };

// A mesh from a flat list of triangle corners.
function soup(positions, color, o) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return mesh(geometry, color, o);
}

// ---------------------------------------------------------------------------
// Terrain. Returns { group, ground(x, z) -> { y, ny } } read off the real facets.
// ---------------------------------------------------------------------------
function buildTerrain(rows, lift) {
    const rand = rng(11);
    const outline = coastline(23, 0.07);
    const pts = [];
    const ring = (r, y, count, phase) => {
        for (let i = 0; i < count; i++) {
            const th = ((i + phase) / count) * Math.PI * 2;
            const f = r * outline(th) + rand.range(-0.15, 0.15);
            pts.push({ x: Math.cos(th) * f, z: Math.sin(th) * f, y });
        }
    };
    // same beach profile as islandBase() in the kit
    ring(RADIUS * 1.32, -5, 30, 0);
    ring(RADIUS * 0.92, 1.1, 38, 0.3);
    ring(RADIUS * 0.83, 1.15, 46, 0);
    ring(RADIUS * 0.765, MEADOW, 46, 0.5);

    // the bed of the piste
    for (let i = 0; i < rows.length; i += 4) {
        const r = rows[i];
        for (const s of [-1, 0, 1]) {
            const o = s * (r.half + 0.55);
            pts.push({ x: r.x + r.nx * o + rand.range(-0.01, 0.01), z: r.z + r.nz * o, y: r.y });
        }
    }
    // a tidy round pad under each lift station
    for (const [pz, y] of [[LIFT_Z0, rows[rows.length - 1].y], [LIFT_Z1, rows[0].y]]) {
        for (let i = 0; i < 14; i++) {
            const th = (i / 14) * Math.PI * 2;
            const x = LIFT_X + 4.1 * Math.cos(th) + rand.range(-0.05, 0.05), z = pz + 4.1 * Math.sin(th);
            if (nearestOnPiste(rows, x, z).d > PISTE_HALF + 1.2) pts.push({ x, z, y });
        }
    }
    for (const k of PEAKS) pts.push({ x: k.x, z: k.z, y: naturalHeight(k.x, k.z) });

    // a jittered triangular grid everywhere else
    const cell = 2.7;
    for (let j = -12; j <= 12; j++) {
        for (let i = -12; i <= 12; i++) {
            const x = (i + (j & 1) * 0.5) * cell + rand.range(-0.65, 0.65);
            const z = j * cell * 0.87 + rand.range(-0.65, 0.65);
            const bump = rand.range(-1, 1);
            if (Math.hypot(x, z) > RADIUS * 0.72 * outline(Math.atan2(z, x))) continue;
            const near = nearestOnPiste(rows, x, z);
            if (near.d < PISTE_HALF + 1.7) continue;
            if (Math.hypot(x - LIFT_X, z - LIFT_Z0) < 5 || Math.hypot(x - LIFT_X, z - LIFT_Z1) < 5) continue;
            if (PEAKS.some((k) => Math.hypot(x - k.x, z - k.z) < 1.9)) continue;
            const h = gradedHeight(rows, x, z);
            const wild = smooth(0.5, 6, h - MEADOW) * smooth(3, 7, near.d) * smooth(3, 5, Math.abs(x - LIFT_X));
            pts.push({ x, z, y: h + bump * (0.08 + 0.95 * wild) });
        }
    }

    const corners = triangulate(pts);

    // Shave the land wherever a facet would poke through the piste or reach the
    // feet of somebody on the lift.
    const limits = [], p = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < rows.length - 1; i++) {
        for (let side = -1.1; side <= 1.11; side += 0.55) {
            onPiste(rows, i, side, p);
            limits.push({ x: p.x, z: p.z, y: p.y - 0.15 });
        }
    }
    for (let u = 0; u < 1; u += 0.008) {
        onLift(lift, u, p);
        for (const o of [-0.9, 0.9]) limits.push({ x: p.x + o, z: p.z, y: p.y - 3.05 });
    }
    for (const l of limits) l.tri = corners.find((t) => inside(pts, t, l.x, l.z));
    for (let pass = 0; pass < 12; pass++) {
        for (const { x, z, y, tri } of limits) {
            const over = heightIn(pts, tri, x, z) - y;
            if (over > 0) for (const k of tri) pts[k].y -= over;
        }
    }

    const steep = [];
    const byColor = new Map();
    const paint = (color, a, b, c) => {
        if (!byColor.has(color)) byColor.set(color, []);
        byColor.get(color).push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    };
    for (const [ia, ib, ic] of corners) {
        let a = pts[ia], b = pts[ib], c = pts[ic];
        const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (ny < 0) { [b, c] = [c, b]; nx = -nx; ny = -ny; nz = -nz; }
        ny /= Math.hypot(nx, ny, nz);
        const y = (a.y + b.y + c.y) / 3, x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
        steep.push(ny);

        const roll = rand();
        const near = nearestOnPiste(rows, x, z).d;
        const lo = Math.min(a.y, b.y, c.y);
        let color;
        if (lo < MEADOW - 0.5) {
            if (Math.max(a.y, b.y, c.y) > 1.5) color = C.grassDark;
            else color = roll < 0.12 && lo > 0 ? C.sandDark : C.sand;
        } else if (Math.hypot(x - LIFT_X, z - LIFT_Z0) < 4 || near < PISTE_HALF + 0.6) color = C.snow;
        else if (y > 19) color = ny < 0.42 && roll < 0.2 && y < 25 ? C.rock : (roll < 0.35 ? C.snowShade : C.snow);
        else if (y > 11.5 + (roll - 0.5) * 4) {
            color = ny < 0.52 && roll < 0.55 ? (roll < 0.25 ? C.rockDark : C.rock) : (roll < 0.75 ? C.snowShade : C.snow);
        } else if (y > 7.2 + (roll - 0.5) * 3) {
            color = ny > 0.66 && roll < 0.6 ? C.snowShade : (roll < 0.55 ? C.rock : C.rockDark);
        } else if (ny < 0.6) color = roll < 0.6 ? C.rock : C.rockDark;
        else color = roll < 0.3 || y > MEADOW + 1.5 ? C.grassDark : C.grass;
        paint(color, a, b, c);
    }
    const g = new THREE.Group();
    for (const [color, positions] of byColor) g.add(soup(positions, color));

    // height and steepness of the real facets
    const ground = (x, z) => {
        const k = corners.findIndex((t) => inside(pts, t, x, z));
        if (k >= 0) return { y: heightIn(pts, corners[k], x, z), ny: steep[k] };
        return { y: -5, ny: 1 };
    };
    return { group: g, ground, outline };
}

// ---------------------------------------------------------------------------
// Piste surface: `i` is a fractional row, `side` runs from -1 to 1 across it.
// ---------------------------------------------------------------------------
function onPiste(rows, i, side, out) {
    const k = clamp(Math.floor(i), 0, rows.length - 2), f = i - k;
    const a = rows[k], b = rows[k + 1];
    const oa = side * a.half, ob = side * b.half;
    out.x = lerp(a.x + a.nx * oa, b.x + b.nx * ob, f);
    out.z = lerp(a.z + a.nz * oa, b.z + b.nz * ob, f);
    out.y = lerp(a.y, b.y, f) + PISTE_LIFT;
    return out;
}

const quad = (list, a, b, c, d) => list.push(...a, ...b, ...c, ...a, ...c, ...d);

function buildPiste(rows) {
    const top = [], bank = [];
    const at = (r, o, drop) => [r.x + r.nx * o, r.y + PISTE_LIFT - drop, r.z + r.nz * o];
    for (let i = 0; i < rows.length - 1; i++) {
        const a = rows[i], b = rows[i + 1];
        for (let k = -2; k < 2; k++) {
            const lo = k / 2, hi = lo + 0.5;
            quad(top, at(a, lo * a.half, 0), at(b, lo * b.half, 0), at(b, hi * b.half, 0), at(a, hi * a.half, 0));
        }
        for (const s of [-1, 1]) {
            const p = at(a, s * a.half, 0), q = at(b, s * b.half, 0);
            const p2 = at(a, s * (a.half + 0.4), 1.5), q2 = at(b, s * (b.half + 0.4), 1.5);
            if (s > 0) quad(bank, p, q, q2, p2); else quad(bank, p, p2, q2, q);
        }
    }
    // close the two ends
    for (const [r, flip] of [[rows[0], true], [rows[rows.length - 1], false]]) {
        const q = [at(r, -r.half, 0), at(r, -r.half, 1.5), at(r, r.half, 1.5), at(r, r.half, 0)];
        if (flip) q.reverse();
        quad(bank, ...q);
    }
    return group({}, soup(top, C.snow), soup(bank, C.snowShade));
}

// Lines the snowboarders take: S-turns across the piste, as a table of poses.
const STEPS = 480;
function carveLine(rows, turns, phase, width) {
    const n = rows.length - 1;
    const line = { x: new Float32Array(STEPS + 1), y: new Float32Array(STEPS + 1), z: new Float32Array(STEPS + 1),
        yaw: new Float32Array(STEPS + 1), pitch: new Float32Array(STEPS + 1), lean: new Float32Array(STEPS + 1) };
    const p = new THREE.Vector3();
    for (let i = 0; i <= STEPS; i++) {
        const f = i / STEPS;
        const calm = smooth(0, 0.12, f) * smooth(1, 0.82, f);
        onPiste(rows, f * n, width * calm * Math.sin(phase + f * turns * Math.PI * 2), p);
        line.x[i] = p.x; line.y[i] = p.y; line.z[i] = p.z;
    }
    let last = 0;
    for (let i = 0; i <= STEPS; i++) {
        const a = Math.max(0, i - 5), b = Math.min(STEPS, i + 5);
        const dx = line.x[b] - line.x[a], dz = line.z[b] - line.z[a];
        let yaw = Math.atan2(dx, dz);
        while (yaw - last > Math.PI) yaw -= Math.PI * 2;
        while (yaw - last < -Math.PI) yaw += Math.PI * 2;
        line.yaw[i] = last = yaw;
        line.pitch[i] = -Math.atan2(line.y[b] - line.y[a], Math.hypot(dx, dz));
    }
    for (let i = 0; i <= STEPS; i++) {
        const a = Math.max(0, i - 6), b = Math.min(STEPS, i + 6);
        line.lean[i] = clamp(-(line.yaw[b] - line.yaw[a]) * 0.8, -0.42, 0.42) * smooth(0, 20, Math.min(i, STEPS - i));
    }
    return line;
}

// The track a board leaves behind: a thin strip just above the snow.
function buildTrack(line) {
    const list = [];
    const at = (i, s) => [line.x[i] + Math.cos(line.yaw[i]) * s, line.y[i] + 0.05, line.z[i] - Math.sin(line.yaw[i]) * s];
    for (let i = 14; i < STEPS - 14; i += 4) quad(list, at(i, -0.12), at(i + 4, -0.12), at(i + 4, 0.12), at(i, 0.12));
    const m = soup(list, C.snowShade);
    m.castShadow = false;
    return m;
}

// ---------------------------------------------------------------------------
// Lift: a closed loop of points, evenly spaced, starting where the up side starts.
// ---------------------------------------------------------------------------
function layLift(rows) {
    const y0 = rows[rows.length - 1].y + PISTE_LIFT + 2.75;
    const y1 = rows[0].y + PISTE_LIFT + 2.75;
    const posts = [{ z: LIFT_Z0, y: y0 }];
    for (const z of TOWERS_Z) posts.push({ z, y: Math.min(gradedHeight(rows, LIFT_X, z) + 5, y1) });
    posts.push({ z: LIFT_Z1, y: y1 });

    const side = []; // bottom -> top, cable sagging a little between posts
    for (let i = 0; i < posts.length - 1; i++) {
        const a = posts[i], b = posts[i + 1];
        for (let k = 0; k < 12; k++) {
            const f = k / 12;
            side.push([lerp(a.z, b.z, f), lerp(a.y, b.y, f) - 1.3 * f * (1 - f)]);
        }
    }
    side.push([LIFT_Z1, y1]);
    const rough = [];
    for (const [z, y] of side) rough.push(new THREE.Vector3(LIFT_X + LIFT_HALF, y, z));
    for (let k = 1; k < 10; k++) {
        const th = (k / 10) * Math.PI;
        rough.push(new THREE.Vector3(LIFT_X + LIFT_HALF * Math.cos(th), y1, LIFT_Z1 - LIFT_HALF * Math.sin(th)));
    }
    const upCount = side.length - 1;
    for (const [z, y] of side.slice().reverse()) rough.push(new THREE.Vector3(LIFT_X - LIFT_HALF, y, z));
    for (let k = 1; k <= 10; k++) {
        const th = (k / 10) * Math.PI;
        rough.push(new THREE.Vector3(LIFT_X - LIFT_HALF * Math.cos(th), y0, LIFT_Z0 + LIFT_HALF * Math.sin(th)));
    }
    const s = [0];
    for (let i = 1; i < rough.length; i++) s.push(s[i - 1] + rough[i].distanceTo(rough[i - 1]));
    const total = s[s.length - 1];
    return { posts, points: rough, s, total, topAt: s[upCount] / total };
}

// Position and heading on the loop at fraction u (0..1). Writes into `out`.
function onLift(lift, u, out) {
    const { points, s, total } = lift;
    const d = u * total;
    let lo = 0, hi = s.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid] <= d) lo = mid; else hi = mid; }
    const a = points[lo], b = points[hi], f = (d - s[lo]) / (s[hi] - s[lo]);
    out.x = lerp(a.x, b.x, f);
    out.y = lerp(a.y, b.y, f);
    out.z = lerp(a.z, b.z, f);
    return out;
}

function buildLift(lift, rows, ground) {
    const g = new THREE.Group();
    // cable
    const p = lift.points;
    for (let i = 0; i < p.length - 1; i++) {
        const len = p[i].distanceTo(p[i + 1]);
        const c = box(0.13, 0.13, len + 0.06, C.black);
        c.position.copy(p[i]).lerp(p[i + 1], 0.5);
        c.lookAt(p[i + 1]);
        g.add(c);
    }
    // towers
    for (const post of lift.posts.slice(1, -1)) {
        const y = ground(LIFT_X, post.z).y;
        const h = post.y - y;
        g.add(cyl(0.26, 0.4, h + 0.5, C.slate, { x: LIFT_X, y: y + h / 2, z: post.z }, 6));
        g.add(cyl(0.7, 0.85, 0.9, C.rock, { x: LIFT_X, y: y + 0.1, z: post.z }, 6));
        g.add(box(LIFT_HALF * 2 + 0.5, 0.28, 0.4, C.slate, { x: LIFT_X, y: post.y + 0.3, z: post.z }));
        for (const s of [-1, 1]) g.add(box(0.3, 0.3, 1.3, C.gold, { x: LIFT_X + s * LIFT_HALF, y: post.y + 0.12, z: post.z, rx: 0.45 }));
    }
    // stations: a red gabled roof over the wheel
    const station = (z, y, wheelY, zBack, zFront, bottom) => {
        const top = wheelY - y;
        const depth = zFront - zBack, zc = (zFront + zBack) / 2 - z;
        const s = group({ x: LIFT_X, y, z });
        s.add(cyl(LIFT_HALF, LIFT_HALF, 0.22, C.gold, { y: top }, 14));
        s.add(cyl(0.35, 0.5, top + 0.8, C.slate, { y: top / 2 }, 6));
        const eave = top + 0.75, w = 3.15;
        for (const sx of [-1, 1]) {
            const tilt = 0.42, slab = w / Math.cos(tilt) + 0.15;
            s.add(box(slab, 0.28, depth + 0.6, C.coral, { x: sx * w / 2, y: eave + (w / 2) * Math.tan(tilt), z: zc, rz: -sx * tilt }));
            s.add(box(slab * 0.62, 0.22, depth + 0.2, C.snow, { x: sx * w * 0.32, y: eave + 0.24 + w * 0.68 * Math.tan(tilt), z: zc, rz: -sx * tilt }));
            for (const pz of [zBack - z + 0.2, zFront - z - 0.2]) {
                s.add(box(0.3, eave + 2.4, 0.3, C.woodDark, { x: sx * 2.75, y: eave / 2 - 1.1, z: pz }));
            }
        }
        if (bottom) {
            const zf = zFront - z;
            s.add(box(5.7, eave + 0.6, 0.3, C.wood, { y: eave / 2 - 0.2, z: zf - 0.1 }));
            s.add(box(3.6, 0.8, 0.3, C.wood, { y: eave + 0.45, z: zf - 0.1 }));
            for (const x of [-1.5, 1.5]) {
                s.add(box(1.5, 1.15, 0.1, C.parchment, { x, y: 1.9, z: zf + 0.08 }));
                s.add(box(1.2, 0.85, 0.1, C.glass, { x, y: 1.9, z: zf + 0.13 }));
            }
            s.add(box(0.3, eave + 0.4, depth - 0.3, C.wood, { x: -2.75, y: eave / 2 - 0.2, z: zc }));
        }
        return s;
    };
    const last = lift.posts.length - 1;
    g.add(station(LIFT_Z0, rows[rows.length - 1].y, lift.posts[0].y, LIFT_Z0 - 1.8, LIFT_Z0 + 2.7, true));
    g.add(station(LIFT_Z1, rows[0].y, lift.posts[last].y, LIFT_Z1 - 2.5, LIFT_Z1 + 2.6, false));
    return g;
}

// ---------------------------------------------------------------------------
// Scenery
// ---------------------------------------------------------------------------
function buildChalet() {
    const g = new THREE.Group();
    g.add(box(8, 1.8, 6.4, C.rock, { y: 0.3 }));                       // stone footing
    g.add(box(7.6, 2.6, 6, C.wood, { y: 2.4 }));                       // ground floor
    g.add(box(7.9, 0.25, 6.3, C.woodDark, { y: 3.7 }));
    g.add(box(7.6, 1.5, 6, C.wood, { y: 4.4 }));                       // upper floor
    // gable ends facing front and back
    const gable = new THREE.CylinderGeometry(1, 1, 5.98, 3, 1).rotateX(Math.PI / 2);
    gable.computeBoundingBox();
    const bb = gable.boundingBox;
    const tall = 2.35;
    const flip = Math.abs(bb.max.y - 1) < 0.01 ? 1 : -1;
    g.add(mesh(gable, C.wood, { y: 5.1 + tall / 3, rz: flip > 0 ? 0 : Math.PI, s: [7.6 / 1.732, tall / 1.5, 1] }));
    const tilt = Math.atan2(tall, 3.8), slab = Math.hypot(4.7, 4.7 * Math.tan(tilt));
    for (const s of [-1, 1]) {
        const mid = 4.7 / 2;
        g.add(box(slab, 0.3, 7.8, C.woodDark, { x: s * mid, y: 5.2 + tall - mid * Math.tan(tilt), rz: -s * tilt }));
        g.add(box(slab * 0.9, 0.4, 7.4, C.snow, { x: s * mid * 0.9, y: 5.52 + tall - mid * 0.9 * Math.tan(tilt), rz: -s * tilt }));
    }
    // front: door, windows with coral shutters, balcony
    g.add(box(1.3, 2, 0.15, C.woodDark, { x: 0, y: 2.1, z: 3.05 }));
    const win = (x, y) => {
        g.add(box(1.1, 1.05, 0.14, C.parchment, { x, y, z: 3.03 }));
        g.add(box(0.8, 0.75, 0.14, C.glass, { x, y, z: 3.08 }));
        for (const s of [-1, 1]) g.add(box(0.42, 1.05, 0.14, C.coral, { x: x + s * 0.8, y, z: 3.05 }));
    };
    win(-2.4, 2.4); win(2.4, 2.4); win(-1.7, 5); win(1.7, 5);
    g.add(box(7, 0.2, 1.2, C.woodDark, { y: 3.72, z: 3.6 }));
    g.add(box(7, 0.16, 0.14, C.woodDark, { y: 4.4, z: 4.12 }));
    for (let i = 0; i < 9; i++) g.add(box(0.14, 0.7, 0.12, C.parchment, { x: -3.3 + i * 0.825, y: 4.05, z: 4.12 }));
    // terrace with a table and parasols
    g.add(box(9.4, 1.4, 3.6, C.sepia, { y: 0.3, z: 4.9 }));
    for (const [x, col] of [[-3, C.coral], [3, C.gold]]) {
        g.add(cyl(0.07, 0.07, 2.4, C.woodDark, { x, y: 2.1, z: 5.3 }, 5));
        g.add(cone(1.35, 0.7, col, { x, y: 3.3, z: 5.3 }, 8));
        g.add(cyl(0.6, 0.6, 0.12, C.wood, { x, y: 1.7, z: 5.3 }, 8));
    }
    g.add(box(0.9, 2.3, 0.9, C.rockDark, { x: 2.1, y: 7.3, z: -1.2 })); // chimney
    g.add(box(1.15, 0.25, 1.15, C.snow, { x: 2.1, y: 8.5, z: -1.2 }));
    // snowboards leaning against the wall
    [C.coral, C.seaLight, C.gold].forEach((col, i) =>
        g.add(box(0.36, 1.7, 0.1, col, { x: 4.02, y: 1.95, z: 0.6 + i * 0.7, ry: Math.PI / 2, rx: 0 })));
    return g;
}

function buildCow() {
    const g = new THREE.Group();
    g.add(box(0.85, 0.8, 1.6, C.parchment, { y: 1 }));
    g.add(box(0.9, 0.5, 0.6, C.wood, { y: 1.18, z: -0.2 }));
    g.add(box(0.5, 0.5, 0.6, C.wood, { y: 1.3, z: 1.05 }));
    g.add(box(0.42, 0.28, 0.2, C.parchment, { y: 1.16, z: 1.4 }));
    for (const x of [-0.28, 0.28]) for (const z of [-0.6, 0.6]) g.add(box(0.2, 0.7, 0.2, C.parchment, { x, y: 0.32, z }));
    g.add(box(0.9, 0.12, 0.14, C.white, { y: 1.55, z: 1 }));
    return g;
}

function buildScenery(rows, land) {
    const g = new THREE.Group();
    const rand = rng(5);
    const { ground, outline } = land;
    const put = (obj, x, z, sink = 0.15) => { obj.position.set(x, ground(x, z).y - sink, z); g.add(obj); return obj; };

    const chalet = buildChalet();
    chalet.rotation.y = CHALET.ry;
    put(chalet, CHALET.x, CHALET.z, 0);

    // pines on the lower slopes
    const trees = [];
    for (let i = 0; i < 1500 && trees.length < 74; i++) {
        const x = rand.range(-27, 27), z = rand.range(-24, 26);
        const h = rand.range(2.8, 4.8);
        if (Math.hypot(x, z) > RADIUS * 0.73 * outline(Math.atan2(z, x))) continue;
        const spot = ground(x, z);
        if (spot.y > 11.5 || spot.ny < 0.52) continue;
        if (spot.y < MEADOW + 0.7 && rand() < 0.8) continue;                      // keep the meadow open
        if (nearestOnPiste(rows, x, z).d < PISTE_HALF + 1.6) continue;
        if (Math.abs(x - LIFT_X) < 4 && z > LIFT_Z1 - 4 && z < LIFT_Z0 + 5) continue;
        if (Math.hypot(x - CHALET.x, z - CHALET.z - 1) < 8.2) continue;
        if (x < -10 && z > 14.5 && z > -x - 2) continue;                          // room for the cows
        if (COWS.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 3)) continue;
        if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.9)) continue;
        trees.push({ x, z });
        const tree = pine(h, { ry: rand.range(0, 6) });
        if (spot.y > 6) tree.add(cone(h * 0.13, h * 0.24, C.snow, { y: h * 0.905, ry: 1 }, 6));
        put(tree, x, z, 0.3);
    }

    // boulders along the beach and the foot of the rocks
    for (let i = 0; i < 13; i++) {
        const th = rand.range(0, Math.PI * 2), r = RADIUS * rand.range(0.86, 0.95) * outline(th);
        const s = rand.range(0.6, 1.4);
        put(ball(s, rand() < 0.5 ? C.rock : C.rockDark, { ry: rand.range(0, 6), rx: rand.range(0, 6) }, 0), Math.cos(th) * r, Math.sin(th) * r, 0);
    }

    // piste markers
    for (let i = 13; i < rows.length - 17; i += 15) {
        const r = rows[i];
        for (const s of [-1, 1]) {
            const o = s * (r.half - 0.1);
            g.add(cyl(0.09, 0.09, 1.5, C.coral, { x: r.x + r.nx * o, y: r.y + PISTE_LIFT + 0.7, z: r.z + r.nz * o }, 5));
        }
    }

    // the summit cross, square to the viewer
    const top = PEAKS[0];
    g.add(group({ x: top.x, y: MEADOW + top.h - 0.4, z: top.z, ry: -TURN },
        box(0.26, 3, 0.26, C.woodDark, { y: 1.4 }), box(1.5, 0.26, 0.26, C.woodDark, { y: 2.1 })));

    for (const [x, z, ry] of COWS) {
        const cow = buildCow();
        cow.rotation.y = ry;
        put(cow, x, z, 0.05);
    }
    return { group: g, chalet };
}

// ---------------------------------------------------------------------------
// Little people. Facing +Z; the board points along +Z when riding.
// `jacket` parts are tinted per person, the rest has fixed colours.
// ---------------------------------------------------------------------------
const SKIN = 0xe8b796;
const TROUSERS = 0x3f4c5c;

function riderParts() {
    // standing sideways on the board, knees bent, arms out
    const body = group({},
        box(0.5, 0.12, 2, C.black, { y: 0.08 }),
        box(0.46, 0.12, 0.34, C.black, { y: 0.16, z: 1.08, rx: -0.4 }),
        box(0.46, 0.12, 0.34, C.black, { y: 0.16, z: -1.08, rx: 0.4 }),
        box(0.36, 0.72, 0.32, TROUSERS, { y: 0.46, z: 0.36, rx: -0.25 }),
        box(0.36, 0.72, 0.32, TROUSERS, { y: 0.46, z: -0.36, rx: 0.25 }),
        ball(0.3, SKIN, { x: 0.05, y: 1.76 }, 1),
        box(0.16, 0.2, 0.42, C.black, { x: 0.27, y: 1.8, z: 0.06 }),
    );
    const jacket = group({},
        box(0.56, 0.78, 0.72, 0xffffff, { x: 0.05, y: 1.12, rz: -0.12 }),
        box(0.24, 0.24, 0.75, 0xffffff, { x: 0.05, y: 1.3, z: 0.62, rx: 0.3 }),
        box(0.24, 0.24, 0.75, 0xffffff, { x: 0.05, y: 1.3, z: -0.62, rx: -0.3 }),
        ball(0.34, 0xffffff, { x: 0.01, y: 1.86, s: [1, 0.8, 1] }, 1),
    );
    return { body, jacket };
}

// Seated, relative to the cable the chair hangs from.
const SEAT_Y = -1.85;
function sitterParts() {
    const y = SEAT_Y + 0.1;
    const body = group({ y },
        box(0.7, 0.3, 0.75, TROUSERS, { y: 0.16, z: 0.3 }),
        box(0.62, 0.62, 0.26, TROUSERS, { y: -0.2, z: 0.62 }),
        box(2, 0.12, 0.46, C.black, { y: -0.52, z: 0.72 }),
        ball(0.3, SKIN, { y: 1.18, z: 0.12 }, 1),
        box(0.42, 0.2, 0.16, C.black, { y: 1.22, z: 0.36 }),
    );
    const jacket = group({ y },
        box(0.76, 0.76, 0.5, 0xffffff, { y: 0.56, z: 0.08 }),
        box(0.22, 0.24, 0.6, 0xffffff, { x: 0.42, y: 0.5, z: 0.3 }),
        box(0.22, 0.24, 0.6, 0xffffff, { x: -0.42, y: 0.5, z: 0.3 }),
        ball(0.34, 0xffffff, { y: 1.29, z: 0.07, s: [1, 0.8, 1] }, 1),
    );
    return { body, jacket };
}

function chairParts() {
    return group({},
        box(0.24, 0.26, 0.6, C.gold, {}),
        box(0.13, 1.7, 0.13, C.slate, { y: -0.8, z: -0.32 }),
        box(0.13, 0.13, 0.45, C.slate, { y: -0.08, z: -0.16 }),
        box(1.9, 0.14, 0.85, C.woodDark, { y: SEAT_Y, z: 0.12 }),
        box(1.9, 0.62, 0.12, C.gold, { y: SEAT_Y + 0.42, z: -0.32 }),
        box(0.1, 0.4, 0.75, C.slate, { x: -0.92, y: SEAT_Y + 0.25, z: 0.08 }),
        box(0.1, 0.4, 0.75, C.slate, { x: 0.92, y: SEAT_Y + 0.25, z: 0.08 }),
    );
}

// Merge a group into one geometry and draw it `count` times in one draw call.
function crowd(parts, count) {
    const merged = bake(group({}, parts));
    const m = new THREE.InstancedMesh(merged.geometry, merged.material, count);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = true;
    m.receiveShadow = false;
    m.frustumCulled = false;
    m.userData.keep = true;
    return m;
}

const JACKETS = [C.coral, C.gold, 0x3f8fd0, 0xd8508a, 0x58b368, 0xf0803c, 0x8a63c8, 0xe04848, 0x2fb3a8, 0xf2d13d];

// ---------------------------------------------------------------------------
export function create() {
    const g = new THREE.Group(); // everything, in the island's own unturned space

    const rows = layPiste();
    const lift = layLift(rows);
    const land = buildTerrain(rows, lift);
    
    const lines = [carveLine(rows, 6, 0, 0.62), carveLine(rows, 7, 2.2, 0.5), carveLine(rows, 5, 3.6, 0.66)];
    const scenery = buildScenery(rows, land);

    g.add(land.group, buildPiste(rows), buildLift(lift, rows, land.ground), scenery.group);
    for (const line of lines) g.add(buildTrack(line));

    // chimney position in island space, before baking takes the chalet apart
    g.updateMatrixWorld(true);
    const chimney = scenery.chalet.localToWorld(new THREE.Vector3(2.1, 8.7, -1.2));
    bake(g);

    // moving things
    const standing = riderParts(), seated = sitterParts();
    const chairs = crowd(chairParts(), CHAIRS);
    const standBody = crowd(standing.body, CHAIRS), standJacket = crowd(standing.jacket, CHAIRS);
    const sitBody = crowd(seated.body, CHAIRS), sitJacket = crowd(seated.jacket, CHAIRS);
    const tint = new THREE.Color();
    for (let i = 0; i < CHAIRS; i++) {
        tint.setHex(JACKETS[i % JACKETS.length]);
        standJacket.setColorAt(i, tint);
        sitJacket.setColorAt(i, tint);
    }
    const PUFFS = 5;
    const windX = Math.cos(TURN), windZ = Math.sin(TURN); // the smoke drifts to screen-right
    const smoke = crowd(group({}, ball(0.6, C.white, {}, 0)), PUFFS);
    smoke.castShadow = false;
    g.add(chairs, standBody, standJacket, sitBody, sitJacket, smoke);

    const pose = new THREE.Object3D();
    pose.rotation.order = 'YXZ';
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    const here = new THREE.Vector3(), ahead = new THREE.Vector3();

    const HOP = 0.012;                       // share of the period spent stepping on or off
    const offAt = lift.topAt + 0.006;        // where they leave the chair, under the roof

    function update(dt, t) {
        for (let i = 0; i < CHAIRS; i++) {
            let u = t / PERIOD + i / CHAIRS;
            u -= Math.floor(u);

            // chair: hangs from the cable, facing along it, swaying a touch
            onLift(lift, u, here);
            onLift(lift, u + 0.004 >= 1 ? u - 0.996 : u + 0.004, ahead);
            const yaw = Math.atan2(ahead.x - here.x, ahead.z - here.z);
            pose.position.copy(here);
            pose.rotation.set(0.05 * Math.sin(t * 1.3 + i * 2.1), yaw, 0);
            pose.scale.setScalar(1);
            pose.updateMatrix();
            chairs.setMatrixAt(i, pose.matrix);

            const sitting = u < offAt;
            sitBody.setMatrixAt(i, sitting ? pose.matrix : gone);
            sitJacket.setMatrixAt(i, sitting ? pose.matrix : gone);
            if (sitting) {
                standBody.setMatrixAt(i, gone);
                standJacket.setMatrixAt(i, gone);
                continue;
            }

            // snowboarder: v runs 0..1 down the piste, slower at both ends
            const v = (u - offAt) / (1 - offAt);
            const f = v - (0.55 / (2 * Math.PI)) * Math.sin(2 * Math.PI * v);
            const line = lines[i % lines.length];
            const at = f * STEPS, k = Math.min(STEPS - 1, Math.floor(at)), w = at - k;
            // step down from the chair at the top, up onto it at the bottom
            const step = 0.45 * Math.max(1 - smooth(0, HOP, u - offAt), 1 - smooth(0, HOP, 1 - u));
            const lean = lerp(line.lean[k], line.lean[k + 1], w);
            pose.position.set(
                lerp(line.x[k], line.x[k + 1], w),
                lerp(line.y[k], line.y[k + 1], w) + step + Math.abs(Math.sin(lean)) * 0.24,
                lerp(line.z[k], line.z[k + 1], w),
            );
            pose.rotation.set(lerp(line.pitch[k], line.pitch[k + 1], w), lerp(line.yaw[k], line.yaw[k + 1], w), lean);
            pose.scale.setScalar(1.15);
            pose.updateMatrix();
            standBody.setMatrixAt(i, pose.matrix);
            standJacket.setMatrixAt(i, pose.matrix);
        }
        chairs.instanceMatrix.needsUpdate = true;
        standBody.instanceMatrix.needsUpdate = true;
        standJacket.instanceMatrix.needsUpdate = true;
        sitBody.instanceMatrix.needsUpdate = true;
        sitJacket.instanceMatrix.needsUpdate = true;

        // smoke: puffs swell as they leave the chimney and shrink away higher up
        for (let i = 0; i < PUFFS; i++) {
            let u = t / 7 + i / PUFFS;
            u -= Math.floor(u);
            const drift = u * u * 2.6, waft = 0.4 * Math.sin(u * 5 + i);
            pose.position.set(chimney.x + windX * drift - windZ * waft, chimney.y + u * 5.5, chimney.z + windZ * drift + windX * waft);
            pose.rotation.set(u * 2, i + u, 0);
            pose.scale.setScalar(1.5 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.7)), 0.8) + 0.001);
            pose.updateMatrix();
            smoke.setMatrixAt(i, pose.matrix);
        }
        smoke.instanceMatrix.needsUpdate = true;
    }
    update(0, 0);

    g.rotation.y = TURN;
    return { group: group({}, g), radius: RADIUS, update };
}
