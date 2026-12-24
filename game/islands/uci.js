// UC Irvine: a very large, very friendly giant anteater having lunch in the park.

import * as THREE from 'three';
import { C, mesh, group, box, cyl, cone, ball, rng, jitter, islandBase, palm, roundTree, bake } from '../lib/kit.js';

const RADIUS = 24;            // collision radius
const LAND = 22.6;            // a touch smaller, so the wobbly beach stays inside it

// Colours only this island needs.
const GRASS = 0x9cbd68;       // sunny green
const COAT = 0x94806c;        // grey-brown fur
const COAT_DARK = 0x5f4e42;
const TAIL = 0x7b6656;
const TAIL_LIGHT = 0x8b7464;
const TAIL_DARK = 0x6a574a;
const FACE = 0xb3a08a;        // the head is a shade paler than the body
const STRIPE = 0x2d2a2b;
const CREAM = 0xf4ead4;
const CLAW = 0x3d3633;
const TONGUE = 0xec7f93;
const EARTH = 0xb0764f;       // termite mound
const EARTH_DARK = 0x8e5a3c;
const POPPY = 0xf28a2e;
const EUCALYPTUS = 0x86a98a;
const EUCALYPTUS_DARK = 0x6c927a;
const BARK = 0xd8ccb8;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => { const u = clamp01((v - a) / (b - a)); return u * u * (3 - 2 * u); };
const lerp = (a, b, u) => a + (b - a) * u;

// ---------------------------------------------------------------------------
// Skins: a "skin" is a plain list of coloured triangles [a, b, c, colour].
// loft() makes one by joining up rings, paint() dyes part of it with a crisp edge.
// ---------------------------------------------------------------------------

// Smooth curve through rows of numbers (Catmull-Rom), n steps per gap.
function refine(rows, n) {
    const out = [];
    for (let i = 0; i < rows.length - 1; i++) {
        const p0 = rows[Math.max(i - 1, 0)], p1 = rows[i], p2 = rows[i + 1], p3 = rows[Math.min(i + 2, rows.length - 1)];
        for (let k = 0; k < n; k++) {
            const u = k / n;
            out.push(p1.map((_, c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * u * u * u)));
        }
    }
    out.push(rows[rows.length - 1]);
    return out;
}

// Each row is one ring.
//   along 'x': [x, y, z, half height up, half height down, half width]
//   along 'y': [x, y, z, half length in front, half length behind, half width]
function loft(rows, along, color, { sides = 10, rough = 0, rand } = {}) {
    const rings = rows.map(([x, y, z, up, down, w]) => Array.from({ length: sides }, (_, i) => {
        const a = ((i + 0.5) / sides) * Math.PI * 2;
        const s = Math.sin(a) * (Math.sin(a) > 0 ? up : down), c = Math.cos(a) * w;
        const p = along === 'x' ? [x, y + s, z + c] : [x + s, y, z + c];
        return rough ? p.map((v) => v + rand.range(-rough, rough)) : p;
    }));
    const skin = [];
    const add = (a, b, c, row) => {
        // wind the triangle so that it faces away from the middle of its ring
        const u = b.map((v, k) => v - a[k]), v = c.map((q, k) => q - a[k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const out = n.reduce((sum, q, k) => sum + q * ((a[k] + b[k] + c[k]) / 3 - row[k]), 0);
        skin.push(out < 0 ? [a, c, b, color] : [a, b, c, color]);
    };
    const mid = (p, q) => p.map((v, k) => (v + q[k]) / 2);
    for (let r = 0; r < rings.length - 1; r++) {
        const m = mid(rows[r], rows[r + 1]);
        for (let i = 0; i < sides; i++) {
            const j = (i + 1) % sides;
            add(rings[r][i], rings[r + 1][i], rings[r + 1][j], m);
            add(rings[r][i], rings[r + 1][j], rings[r][j], m);
        }
    }
    for (const [end, next] of [[0, 1], [rows.length - 1, rows.length - 2]]) {
        for (let i = 0; i < sides; i++) add(rows[end].slice(0, 3), rings[end][i], rings[end][(i + 1) % sides], rows[next]);
    }
    return skin;
}

// Dye the part of a skin where field(x, y, z) > 0, cutting triangles at the edge.
function paint(skin, color, field) {
    const out = [];
    for (const tri of skin) {
        const f = [0, 1, 2].map((k) => field(...tri[k]));
        const inside = f.filter((v) => v > 0).length;
        if (inside === 0) { out.push(tri); continue; }
        if (inside === 3) { out.push([tri[0], tri[1], tri[2], color]); continue; }
        // i is the corner that is alone on its side of the edge
        const i = [0, 1, 2].find((k) => (f[k] > 0) === (inside === 1));
        const j = (i + 1) % 3, k = (i + 2) % 3;
        const cut = (a, b) => tri[a].map((v, n) => lerp(v, tri[b][n], f[a] / (f[a] - f[b])));
        const p = cut(i, j), q = cut(i, k);
        const alone = inside === 1 ? color : tri[3], rest = inside === 1 ? tri[3] : color;
        out.push([tri[i], p, q, alone], [p, tri[j], tri[k], rest], [p, tri[k], q, rest]);
    }
    return out;
}

// Cut every triangle into four.
function quarter(skin) {
    const mid = (p, q) => p.map((v, k) => (v + q[k]) / 2);
    return skin.flatMap(([a, b, c, color]) => {
        const p = mid(a, b), q = mid(b, c), s = mid(c, a);
        return [[a, p, s, color], [p, b, q, color], [s, q, c, color], [p, q, s, color]];
    });
}

// One mesh per colour, ready for bake().
function skinMeshes(skin) {
    const byColor = new Map();
    for (const [a, b, c, color] of skin) {
        if (!byColor.has(color)) byColor.set(color, []);
        byColor.get(color).push(...a, ...b, ...c);
    }
    return [...byColor].map(([color, points]) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
        geometry.computeVertexNormals();
        return mesh(geometry, color);
    });
}

// ---------------------------------------------------------------------------
// The anteater. Built nose towards +X, feet on y = 0; the camera
// sees his +Z flank. His body and tail are single skins that are bent
// by hand every frame, so there are no joints to come apart.
// ---------------------------------------------------------------------------
const SCALE = 1.02;
const NECK = { x: 3.4, y: 4.7 };            // the head turns about this point ...
const NECK_FROM = 2.6, NECK_TO = 6.3;       // ... fully beyond NECK_TO, not at all before NECK_FROM
const HEAD_UP = 0.13, HEAD_DOWN = -0.07;
const NOSE = { x: 11.7, y: 1.3 };

function torso(r) {
    const spine = refine([
        [-5.6, 4.6, 0, 0.6, 0.7, 0.6],
        [-4.9, 4.55, 0, 1.45, 1.6, 1.5],
        [-3.4, 4.5, 0, 2.15, 2.1, 2.15],
        [-1.2, 4.7, 0, 2.45, 2.3, 2.4],
        [1.0, 4.9, 0, 2.5, 2.4, 2.25],
        [2.8, 4.85, 0, 2.15, 2.3, 1.9],
        [4.2, 4.6, 0, 1.65, 1.75, 1.5],
        [5.6, 4.2, 0, 1.3, 1.2, 1.22],
        [6.8, 3.7, 0, 1.05, 0.92, 1.0],
        [8.0, 3.1, 0, 0.7, 0.62, 0.7],
        [9.6, 2.32, 0, 0.47, 0.44, 0.48],
        [11.0, 1.62, 0, 0.36, 0.33, 0.37],
        [NOSE.x, NOSE.y, 0, 0.26, 0.26, 0.27],
    ], 2);
    let skin = loft(spine, 'x', COAT, { sides: 12, rough: 0.05, rand: r });
    skin = quarter(skin); // smaller triangles, so the markings follow their curves

    skin = paint(skin, FACE, (x, y) => x - 4.9 - (y - 4) * 0.4);
    skin = paint(skin, COAT_DARK, (x, y) => (x < 3 ? 3.05 - y + 0.12 * Math.sin(x * 3) : -1));
    // the shoulder stripe: a wedge from the chest up to a point on the back
    const from = [4.3, 3.0], to = [-2.9, 7.0];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const dx = (to[0] - from[0]) / length, dy = (to[1] - from[1]) / length;
    const stripe = (edge) => (x, y) => {
        const s = (x - from[0]) * dx + (y - from[1]) * dy, n = (y - from[1]) * dx - (x - from[0]) * dy;
        return Math.min(lerp(1.3, 0.3, clamp01(s / length)) + edge - Math.abs(n), s + 1.2 + edge);
    };
    skin = paint(skin, CREAM, stripe(0.36));
    skin = paint(skin, STRIPE, stripe(0));
    // nose
    skin = paint(skin, STRIPE, (x) => x - 11.3);

    const g = group({}, ...skinMeshes(skin));
    // a scruffy crest down the back
    for (let i = 0; i < 6; i++) {
        const x = -2.6 - i * 0.5;
        g.add(cone(0.42, 1.5, i % 2 ? COAT_DARK : TAIL, { x, y: 6.72 - i * i * 0.05, rz: 1.25, s: [1, 1, 0.8] }, 4));
    }
    return g;
}

function legs(r) {
    const g = new THREE.Group();
    for (const side of [-1, 1]) {
        // foreleg: pale, thick, dark bands, big claws curling under
        const fx = side > 0 ? 2.8 : 1.7;
        let fore = loft(refine([
            [fx - 0.5, 4.7, side * 0.9, 0.6, 0.6, 0.6],
            [fx - 0.3, 3.0, side * 1.3, 1.05, 1.05, 0.85],
            [fx, 1.6, side * 1.35, 0.82, 0.82, 0.76],
            [fx + 0.1, 0.7, side * 1.35, 0.8, 0.78, 0.76],
            [fx + 0.2, 0, side * 1.35, 0.98, 0.82, 0.86],
        ], 2), 'y', CREAM, { sides: 8, rough: 0.03, rand: r });
        fore = paint(fore, STRIPE, (x, y) => 0.34 - Math.abs(y - 1.75));
        fore = paint(fore, STRIPE, (x, y) => 0.42 - y);
        g.add(...skinMeshes(fore));
        for (let i = -1; i <= 1; i++) {
            g.add(cone(0.2, 1.0, CLAW, { x: fx + 1.25, y: 0.2, z: side * 1.35 + i * 0.46, rz: -1.75, ry: 0 }, 5));
        }
        // hind leg: a big shaggy haunch on a flat foot
        const hx = side > 0 ? -3.9 : -2.7;
        let hind = loft(refine([
            [hx + 0.2, 4.7, side * 1.2, 1.45, 1.4, 1.05],
            [hx + 0.1, 3.1, side * 1.45, 1.4, 1.35, 1.05],
            [hx - 0.1, 1.7, side * 1.5, 0.95, 0.95, 0.85],
            [hx, 0.8, side * 1.5, 0.88, 0.84, 0.8],
            [hx + 0.2, 0, side * 1.5, 1.15, 0.88, 0.88],
        ], 2), 'y', COAT_DARK, { sides: 8, rough: 0.04, rand: r });
        hind = paint(hind, COAT, (x, y) => y - 2.9 - 0.25 * Math.sin(x * 4));
        g.add(...skinMeshes(hind));
        for (let i = -1; i <= 1; i++) g.add(cone(0.17, 0.5, CLAW, { x: hx + 1.35, y: 0.15, z: side * 1.5 + i * 0.46, rz: -1.65 }, 5));
    }
    return g;
}

// The tail starts at TAIL_FROM and is TAIL_LENGTH long, streaming out behind.
const TAIL_FROM = -5.0, TAIL_LENGTH = 8.4;

function tail(r) {
    const rows = refine([
        [-4.4, 4.9, 0, 0.9, 1.0, 0.9],
        [-5.8, 5.4, 0, 1.0, 1.7, 0.95],
        [-7.4, 6.0, 0, 1.25, 2.6, 0.95],
        [-9.2, 6.3, 0, 1.35, 3.0, 0.85],
        [-10.9, 6.0, 0, 1.15, 2.5, 0.7],
        [-12.2, 5.4, 0, 0.7, 1.4, 0.4],
    ], 3);
    let skin = quarter(loft(rows, 'x', TAIL, { sides: 10, rough: 0.07, rand: r }));
    // a paler ridge along the top, darker towards the hem
    const ridge = (x) => 4.9 + 1.5 * Math.sin(clamp01((-4.4 - x) / 9.5) * Math.PI * 0.85);
    skin = paint(skin, TAIL_LIGHT, (x, y) => y - ridge(x) - 0.35 - 0.16 * Math.sin(x * 4));
    skin = paint(skin, TAIL_DARK, (x, y) => ridge(x) - 1.7 - y + 0.25 * Math.sin(x * 4.4));
    const g = group({}, ...skinMeshes(skin));
    // a ragged hem of long locks, combed back
    const lock = (x, y, z, dx, dy, length, w, color) => {
        const d = Math.hypot(dx, dy);
        g.add(cone(w, length, color, { x: x + dx / d * length / 2, y: y + dy / d * length / 2, z, rz: Math.atan2(-dx, dy), s: [1, 1, 0.5] }, 4));
    };
    const n = 9;
    for (let i = 0; i < n; i++) {
        const u = (i + 0.8) / n;
        const [x, y, , , down] = rows[Math.min(rows.length - 1, Math.round(u * (rows.length - 1)))];
        lock(x + 0.5, y - down * 0.62, 0, -0.8, -1, 1.2 + down * 0.42, 1.0, i % 2 ? TAIL_DARK : COAT_DARK);
    }
    // the tip
    for (const [dy, l, color] of [[-0.95, 2.9, TAIL_DARK], [-0.5, 3.0, TAIL], [-0.12, 2.8, TAIL_LIGHT]]) lock(-11.0, 5.6, 0, -1, dy, l, 1.05, color);
    return g;
}

function anteater() {
    const r = rng(1965); // the year the campus opened
    const root = new THREE.Group();
    root.userData.keep = true;
    root.scale.setScalar(SCALE);

    const legMesh = bake(legs(r));
    root.add(legMesh);

    // everything above the legs sways together
    const rig = new THREE.Group();
    root.add(rig);
    const bodyMesh = bake(torso(r)), tailMesh = bake(tail(r));
    rig.add(bodyMesh, tailMesh);

    // the parts that ride on the head share its pivot
    const head = new THREE.Group();
    head.position.set(NECK.x, NECK.y, 0);
    head.rotation.order = 'YZX';
    rig.add(head);
    const onHead = (x, y, z) => ({ x: x - NECK.x, y: y - NECK.y, z });

    const ears = [-1, 1].map((side) => {
        const ear = group({ ...onHead(5.5, 5.15, side * 0.85), rx: side * 0.45 },
            ball(0.46, COAT, { y: 0.36, s: [0.45, 1.05, 0.85] }, 1),
            ball(0.3, 0xd9a48f, { x: 0.13, y: 0.36, s: [0.4, 1.05, 0.85] }, 1));
        const baked = bake(ear);
        baked.castShadow = false;
        head.add(ear);
        return ear;
    });

    const eyes = group(onHead(6.85, 4.1, 0));
    for (const side of [-1, 1]) {
        eyes.add(ball(0.3, STRIPE, { z: side * 0.79 }, 1));
        eyes.add(ball(0.1, C.white, { x: 0.12, y: 0.17, z: side * 1.0 }, 0));
    }
    bake(eyes).castShadow = false;
    head.add(eyes);

    // tongue: one unit long along +X, stretched when it flicks out
    const tongueRows = [[0, 0, 0, 0.12, 0.12, 0.12], [0.35, -0.03, 0, 0.11, 0.11, 0.12], [0.7, -0.02, 0, 0.1, 0.1, 0.11], [1, 0.05, 0, 0.05, 0.05, 0.06]];
    const tongue = group({ ...onHead(NOSE.x - 0.1, NOSE.y - 0.02, 0), rz: -0.3 }, ...skinMeshes(loft(tongueRows, 'x', TONGUE, { sides: 5 })));
    bake(tongue).castShadow = false;
    head.add(tongue);

    // rest shapes and per-corner weights for the bending in pose()
    const restOf = (m, weight) => {
        const pos = m.geometry.attributes.position;
        pos.setUsage(THREE.DynamicDrawUsage);
        m.geometry.computeBoundingSphere();
        m.geometry.boundingSphere.radius += 3;
        const w = new Float32Array(pos.count);
        for (let i = 0; i < pos.count; i++) w[i] = weight(pos.getX(i));
        return { pos, rest: pos.array.slice(), w };
    };
    const body = restOf(bodyMesh, (x) => smooth(NECK_FROM, NECK_TO, x));
    const plume = restOf(tailMesh, (x) => clamp01((TAIL_FROM - x) / TAIL_LENGTH));

    // pitch: nose up (+) or down; yaw: + turns the nose away from the camera;
    // breath, blink, lick: 0..1; wag: phase of the tail
    function pose(pitch, yaw, breath, wag, blink, lick, earL, earR, sway) {
        rig.position.set(sway, breath * 0.05, 0);
        head.rotation.set(0, yaw, pitch);
        ears[0].rotation.z = earL;
        ears[1].rotation.z = earR;
        eyes.scale.y = 1 - 0.92 * blink;
        tongue.visible = lick > 0.02;
        tongue.scale.set(Math.max(0.01, lick * 3.3), 1, 1);

        let { pos, rest, w } = body;
        let a = pos.array;
        for (let i = 0, o = 0; i < w.length; i++, o += 3) {
            const x = rest[o], y = rest[o + 1], z = rest[o + 2], k = w[i];
            if (k === 0) {
                const puff = 1 + 0.035 * breath * clamp01(1 - Math.abs(x + 1) / 4);
                a[o] = x; a[o + 1] = 4.5 + (y - 4.5) * puff; a[o + 2] = z * puff;
                continue;
            }
            const cp = Math.cos(pitch * k), sp = Math.sin(pitch * k), cy = Math.cos(yaw * k), sy = Math.sin(yaw * k);
            const px = x - NECK.x, py = y - NECK.y, qx = px * cp - py * sp;
            a[o] = NECK.x + qx * cy + z * sy;
            a[o + 1] = NECK.y + px * sp + py * cp;
            a[o + 2] = z * cy - qx * sy;
        }
        pos.needsUpdate = true;

        ({ pos, rest, w } = plume);
        a = pos.array;
        for (let i = 0, o = 0; i < w.length; i++, o += 3) {
            const k = w[i], reach = k * (0.35 + 0.65 * k);
            a[o] = rest[o];
            a[o + 1] = rest[o + 1] + Math.sin(wag * 2 - k * 2.4 + 1) * 0.35 * reach;
            a[o + 2] = rest[o + 2] + Math.sin(wag - k * 1.9) * 2.0 * reach;
        }
        pos.needsUpdate = true;
    }

    return { root, pose };
}

// ---------------------------------------------------------------------------
// Scenery
// ---------------------------------------------------------------------------
function eucalyptus(h, r, o) {
    const g = group(o);
    g.add(cyl(h * 0.022, h * 0.042, h * 0.8, BARK, { y: h * 0.4, rz: 0.03 }, 6));
    g.add(cyl(h * 0.012, h * 0.02, h * 0.32, BARK, { x: h * 0.08, y: h * 0.56, rz: -0.6 }, 5));
    const clumps = [[0, 0.9, 0, 0.15], [0.17, 0.72, 0.02, 0.12], [-0.12, 0.75, 0.05, 0.13], [0.03, 0.66, -0.13, 0.11], [0.02, 0.76, 0.13, 0.1]];
    clumps.forEach(([x, y, z, s], i) => g.add(ball(h * s, i % 2 ? EUCALYPTUS_DARK : EUCALYPTUS, { x: x * h, y: y * h, z: z * h, s: [1, 0.85, 1], ry: r() * 6 }, 0)));
    return g;
}

function poppies(n, spread, r, o) {
    const g = group(o);
    for (let i = 0; i < n; i++) {
        const a = r() * 6.28, d = Math.sqrt(r()) * spread;
        const x = Math.cos(a) * d, z = Math.sin(a) * d * 0.8, h = r.range(0.3, 0.55);
        g.add(cone(0.16, h, C.leaf, { x, y: h / 2, z }, 3));
        g.add(cone(r.range(0.2, 0.27), 0.26, i % 5 ? POPPY : 0xf7b733, { x, y: h + 0.05, z, rx: Math.PI, ry: r() * 3 }, 5));
    }
    return g;
}

function bench(o) {
    const g = group(o);
    for (const y of [0, 1]) g.add(box(2.2, 0.12, y ? 0.12 : 0.7, C.wood, { y: y ? 1.15 : 0.6, z: y ? -0.38 : 0 }));
    g.add(box(2.2, 0.22, 0.1, C.wood, { y: 0.88, z: -0.36 }));
    for (const x of [-0.85, 0.85]) {
        g.add(box(0.14, 0.6, 0.6, C.slate, { x, y: 0.3 }));
        g.add(box(0.12, 0.75, 0.1, C.slate, { x, y: 0.85, z: -0.43 }));
    }
    return g;
}

function boulder(size, r, o) {
    return mesh(jitter(new THREE.IcosahedronGeometry(size, 1), size * 0.13, r), r.pick([C.rock, C.rockDark]), { ...o, s: [1.15, 0.75, 1] });
}

function mound(r, o) {
    const g = group(o);
    g.add(mesh(jitter(new THREE.CylinderGeometry(0.5, 1.5, 1.1, 9, 2), 0.12, r), EARTH, { y: 0.5 }));
    g.add(cyl(0.32, 0.55, 0.3, EARTH, { y: 1.1 }, 8));
    g.add(cyl(0.22, 0.22, 0.06, STRIPE, { y: 1.24 }, 7));
    g.add(cone(0.7, 0.9, EARTH_DARK, { x: -0.5, y: 0.3, z: 0.9 }, 6));
    for (let i = 0; i < 7; i++) {
        const a = r() * 6.28;
        g.add(ball(r.range(0.1, 0.18), EARTH_DARK, { x: Math.cos(a) * r.range(1.5, 1.9), y: 0.06, z: Math.sin(a) * r.range(1.5, 1.9) }, 0));
    }
    return g;
}

// "ZOT!" planted in flowers; cells are columns across and rows down.
function zot(r, o) {
    const g = group(o);
    const rows = [
        '####..###..#####..#',
        '...#.#...#...#....#',
        '..#..#...#...#....#',
        '.#...#...#...#.....',
        '####..###....#....#',
    ];
    const pitch = [0.6, 0.86];
    rows.forEach((row, j) => [...row].forEach((cell, i) => {
        if (cell !== '#') return;
        g.add(ball(r.range(0.32, 0.38), C.goldLeaf, { x: (i - 9.5) * pitch[0], y: 0.18, z: (j - 2) * pitch[1], ry: r() * 3, s: [1, 0.8, 1.1] }, 0));
    }));
    return g;
}

// Many copies of one small moving model in a single draw call.
function crowd(parts, count) {
    const merged = bake(group({}, ...parts));
    const m = new THREE.InstancedMesh(merged.geometry, merged.material, count);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.userData.keep = true;
    return m;
}

const ANTS = 14;
const CYCLE = 10;                                    // seconds from one meal to the next
const LICKS = [1.5, 4.75, 5.5, 6.25, 7.0, 9.2];           // when the tongue comes out
const LICK_TIME = 0.6;

export function create() {
    const base = islandBase({ radius: LAND, height: 2.4, seed: 21, grass: GRASS, sides: 22 });
    const g = base.group;
    const top = base.topY;
    const r = rng(92697); // the campus postcode

    // the anteater stands a little back and turns his face to the viewer
    const beast = anteater();
    const turn = 0.24;
    beast.root.position.set(-0.3, top - 0.03, -1.6);
    beast.root.rotation.y = -turn;

    // the mound sits where the nose ends up when he bends down
    const nx = NOSE.x - NECK.x, ny = NOSE.y - NECK.y;
    const reach = SCALE * (NECK.x + nx * Math.cos(HEAD_DOWN) - ny * Math.sin(HEAD_DOWN) + 1.35);
    const mx = beast.root.position.x + reach * Math.cos(turn), mz = beast.root.position.z + reach * Math.sin(turn);
    g.add(mound(r, { x: mx, y: top, z: mz, s: 0.85 }));

    // the ring path
    const ring = new THREE.RingGeometry(14.0, 15.3, 44).rotateX(-Math.PI / 2);
    g.add(mesh(ring, C.path, { y: top + 0.06, cast: false }));

    g.add(zot(r, { x: -1.5, y: top, z: 8.6 }));

    // trees: tall ones behind, low ones to the sides
    const at = (deg, d) => ({ x: Math.cos(deg * Math.PI / 180) * d, z: -Math.sin(deg * Math.PI / 180) * d, y: top - 0.05 });
    for (const [deg, d, h] of [[66, 12, 8.2], [108, 12.4, 7.4], [122, 11.8, 8.4]]) g.add(eucalyptus(h, r, { ...at(deg, d), ry: r() * 6 }));
    for (const [deg, d, h] of [[97, 11.4, 4.6], [137, 11.8, 4.4], [40, 11.8, 4.2], [152, 16, 3.6], [88, 16, 3.8], [-32, 16.4, 3.2]]) g.add(roundTree(h, { ...at(deg, d), ry: r() * 6 }));
    for (const [deg, d, h] of [[22, 16.2, 5.6], [30, 15.9, 4.6], [188, 16.3, 4.6], [216, 16.6, 5.0]]) g.add(palm(h, { ...at(deg, d), ry: r() * 6 }));

    for (const [deg, d, n, spread] of [[214, 12, 12, 1.2], [-62, 12.4, 10, 1.0], [-80, 16, 12, 1.2], [255, 16, 9, 1], [196, 16, 9, 1], [55, 16, 10, 1.1]]) g.add(poppies(n, spread, r, at(deg, d)));
    g.add(bench({ ...at(190, 12.4), ry: 1.35 }));
    for (const [deg, d, s] of [[205, 19.4, 0.9], [201, 20.2, 0.5], [-38, 19.6, 0.8], [75, 19.4, 1], [128, 12.6, 0.8]]) {
        g.add(boulder(s, r, { ...at(deg, d), y: d > 17 ? 1.3 : top + 0.2 }));
    }

    bake(g);

    // ---- moving parts ----
    g.add(beast.root);

    const ants = crowd([
        ball(0.17, 0x3b2320, { x: -0.24, y: 0.17, s: [1.3, 0.9, 1] }, 0),
        ball(0.11, 0x3b2320, { y: 0.16 }, 0),
        ball(0.13, 0x3b2320, { x: 0.2, y: 0.18 }, 0),
        box(0.05, 0.04, 0.5, 0x3b2320, { x: -0.03, y: 0.08, ry: 0.35 }),
        box(0.05, 0.04, 0.5, 0x3b2320, { x: 0.03, y: 0.08, ry: -0.35 }),
    ], ANTS);
    g.add(ants);

    // the ants' trail: from the mound round to the front of the lawn
    const trail = new THREE.CatmullRomCurve3([
        [mx, 0, mz + 1.3], [mx - 0.7, 0, mz + 2.8], [mx - 2.5, 0, mz + 4.0], [mx - 3.2, 0, mz + 5.6], [mx - 2.6, 0, mz + 7.0], [mx - 3.4, 0, mz + 8.6],
    ].map((p) => new THREE.Vector3(...p)));
    const STEPS = 60;
    const track = trail.getSpacedPoints(STEPS);
    const antAt = new THREE.Object3D();
    function placeAnt(i, t) {
        const home = i % 2 === 0; // even ants walk to the mound, odd ones away
        const u = (i / ANTS + t * 0.035) % 1;
        const f = (home ? 1 - u : u) * STEPS, k = Math.min(STEPS - 1, Math.floor(f));
        const a = track[k], b = track[k + 1];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), lane = home ? 0.2 : -0.2;
        antAt.position.set(lerp(a.x, b.x, f - k) - dz / len * lane, top + 0.02 + Math.abs(Math.sin(t * 9 + i)) * 0.03, lerp(a.z, b.z, f - k) + dx / len * lane);
        antAt.rotation.y = Math.atan2(-dz, dx) + (home ? Math.PI : 0) + Math.sin(t * 7 + i * 2) * 0.12;
        antAt.scale.setScalar(Math.min(1, u * 14, (1 - u) * 14)); // pop out of and into their holes
        antAt.updateMatrix();
        ants.setMatrixAt(i, antAt.matrix);
    }

    const pulse = (p, start, length) => (p > start && p < start + length ? Math.sin(Math.PI * (p - start) / length) : 0);

    function update(dt, t) {
        const p = t % CYCLE;
        const down = smooth(3, 4.4, p) * (1 - smooth(7.7, 9.1, p));
        const look = smooth(0.2, 1.0, p) * (1 - smooth(2.2, 3.1, p)); // a glance at the viewer
        let lick = 0;
        for (let i = 0; i < LICKS.length; i++) lick += pulse(p, LICKS[i], LICK_TIME);
        const pitch = lerp(HEAD_UP, HEAD_DOWN, down) + Math.sin(t * 1.1) * 0.012 * (1 - down) + Math.sin(p * 8.4) * 0.008 * down;
        const blink = Math.max(pulse(p, 0.5, 0.22), pulse(p, 2.5, 0.22), pulse(p, 5.2, 0.22), pulse(p, 8.8, 0.22));
        const earL = Math.sin(t * 24) * 0.3 * pulse(p, 2.0, 0.5) + Math.sin(t * 24) * 0.3 * pulse(p, 6.0, 0.4);
        const earR = Math.sin(t * 24) * 0.3 * pulse(p, 0.9, 0.5) + Math.sin(t * 24) * 0.3 * pulse(p, 8.1, 0.5);
        beast.pose(pitch, -0.22 * look, 0.5 + 0.5 * Math.sin(t * 1.7), t * 1.25, blink, lick, earL, earR, Math.sin(t * 0.8) * 0.08);

        for (let i = 0; i < ANTS; i++) placeAnt(i, t);
        ants.instanceMatrix.needsUpdate = true;
    }
    update(0, 0);

    return { group: g, radius: RADIUS, update };
}
