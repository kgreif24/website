// UC Irvine: a very large, very friendly giant anteater chasing his lunch up an
// equally large ant hill.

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
const EARTH = 0xb0704a;       // ant hill
const EARTH_DARK = 0x8e5a3c;
const EARTH_LIGHT = 0xe3b98a; // the trodden ants' trail
const ANT = 0x35191a;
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
const SCALE = 0.98;
const NECK = { x: 3.4, y: 4.7 };            // the head turns about this point ...
const NECK_FROM = 2.6, NECK_TO = 6.3;       // ... fully beyond NECK_TO, not at all before NECK_FROM
const HEAD_UP = 0.3, HEAD_DOWN = -0.05;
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

    // tongue: one unit long along +X, stretched and turned by aim()
    const tongueRows = [[0, 0, 0, 0.24, 0.24, 0.24], [0.5, 0, 0, 0.27, 0.27, 0.27], [0.85, 0, 0, 0.33, 0.33, 0.35], [1, 0, 0, 0.18, 0.18, 0.2]];
    const tongue = group(onHead(NOSE.x - 0.1, NOSE.y - 0.02, 0), ...skinMeshes(loft(tongueRows, 'x', TONGUE, { sides: 5 })));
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
    // breath, blink: 0..1; wag: phase of the tail
    function pose(pitch, yaw, breath, wag, blink, earL, earR, sway) {
        rig.position.set(sway, breath * 0.05, 0);
        head.rotation.set(0, yaw, pitch);
        ears[0].rotation.z = earL;
        ears[1].rotation.z = earR;
        eyes.scale.y = 1 - 0.92 * blink;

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

    // Reach the tongue a share `lick` (0..1) of the way to `target`, a point in
    // the island's space; `tip` receives the point it gets to. Call after pose().
    const inHead = new THREE.Matrix4(), toHead = new THREE.Matrix4(), way = new THREE.Vector3();
    const FORWARD = new THREE.Vector3(1, 0, 0);
    function aim(target, lick, tip) {
        tongue.visible = lick > 0.02;
        if (!tongue.visible) return;
        root.updateMatrix();
        rig.updateMatrix();
        head.updateMatrix();
        inHead.multiplyMatrices(root.matrix, rig.matrix).multiply(head.matrix);
        way.copy(target).applyMatrix4(toHead.copy(inHead).invert()).sub(tongue.position);
        const length = way.length() * lick;
        tongue.quaternion.setFromUnitVectors(FORWARD, way.normalize());
        tongue.scale.set(length, 1, 1);
        tip.copy(way).multiplyScalar(length).add(tongue.position).applyMatrix4(inHead);
    }

    return { root, pose, aim };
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

function boulder(size, r, o) {
    return mesh(jitter(new THREE.IcosahedronGeometry(size, 1), size * 0.13, r), r.pick([C.rock, C.rockDark]), { ...o, s: [1.15, 0.75, 1] });
}

// The ant hill: a tall cone with one terrace winding up it. Heights are above
// the lawn; angles run from +X towards the viewer.
const HILL = { x: 11.6, z: 0.6, height: 11.2, foot: 5.1, crown: 1.5 };
const RAMP = { from: Math.PI * 0.86, turns: 2.36, width: 1.5 };
const hillRadius = (y) => HILL.crown + (HILL.foot - HILL.crown) * Math.pow(Math.max(0, 1 - y / HILL.height), 1.15);

// A point on the terrace, u = 0..1 from the foot to the top, `out` across its width.
function onRamp(u, out) {
    const a = RAMP.from - u * RAMP.turns * Math.PI * 2, y = u * HILL.height;
    const d = hillRadius(y) + out;
    return [HILL.x + Math.cos(a) * d, y, HILL.z + Math.sin(a) * d];
}

function antHill(r, o) {
    const g = group(o);
    const shape = new THREE.CylinderGeometry(1, 1, HILL.height + 1.6, 14, 8);
    const pos = shape.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) + (HILL.height - 1.6) / 2;
        const d = y < 0 ? HILL.foot - y * 0.5 : hillRadius(y);
        pos.setXYZ(i, pos.getX(i) * d, y, pos.getZ(i) * d);
    }
    g.add(mesh(jitter(shape, [0.22, 0, 0.22], r), EARTH, { x: HILL.x, z: HILL.z }));

    // the terrace: a pale tread on a dark bank
    const tread = [], bank = [];
    const strip = (list, a, b, c, d) => list.push(...a, ...b, ...c, ...b, ...d, ...c);
    const n = 64;
    const edges = Array.from({ length: n + 1 }, (_, i) => {
        const u = i / n, lip = onRamp(u, RAMP.width * Math.min(1, (1 - u) * 12) + r.range(-0.12, 0.12)), low = onRamp(u, 0.15);
        const y = Math.max(-0.4, low[1] - 1.9), d = hillRadius(y) / hillRadius(low[1]);
        return { inner: onRamp(u, -0.5), lip, low: [HILL.x + (low[0] - HILL.x) * d, y, HILL.z + (low[2] - HILL.z) * d] };
    });
    for (let i = 0; i < n; i++) {
        const p = edges[i], q = edges[i + 1];
        strip(tread, p.inner, p.lip, q.inner, q.lip);
        strip(bank, p.lip, p.low, q.lip, q.low);
    }
    for (const [list, color] of [[tread, EARTH_LIGHT], [bank, EARTH_DARK]]) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
        geometry.computeVertexNormals();
        g.add(mesh(geometry, color));
    }

    // the way in, at the top
    g.add(cyl(1.15, 1.15, 0.1, STRIPE, { x: HILL.x, y: HILL.height + 0.02, z: HILL.z }, 9));
    for (let i = 0; i < 9; i++) {
        const a = i / 9 * 6.28 + 0.2;
        g.add(ball(r.range(0.34, 0.5), i % 3 ? EARTH : EARTH_DARK, { x: HILL.x + Math.cos(a) * 1.45, y: HILL.height, z: HILL.z + Math.sin(a) * 1.45, ry: i }, 0));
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
        g.add(ball(r.range(0.41, 0.47), C.goldLeaf, { x: (i - 9.5) * pitch[0], y: 0.18, z: (j - 2) * pitch[1], ry: r() * 3, s: [1, 0.8, 1.1] }, 0));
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

const CYCLE = 10;             // seconds in one round of the chase
const PER_CYCLE = 8;          // ants setting out in that time
const ANT_GAP = 3.9;          // between one ant and the next
const ANT_SPEED = ANT_GAP * PER_CYCLE / CYCLE;
const LICK_TIME = 0.9;
// When the tongue is out furthest, and how far up the trail it lands: `at` is
// measured from the foot of the hill. A miss stops short; a catch takes the ant.
const LICKS = [
    { time: 2.3, at: -1.2, miss: true },
    { time: 3.4, at: -1.2 },
    { time: 5.7, at: 27.5 },
    { time: 6.8, at: 27.5, miss: true },
    { time: 7.9, at: 27.5 },
];

export function create() {
    const base = islandBase({ radius: LAND, height: 2.4, seed: 21, grass: GRASS, sides: 22 });
    const g = base.group;
    const top = base.topY;
    const r = rng(92697); // the campus postcode

    // the anteater stands on the left, nose to the hill, his face turned to the viewer
    const beast = anteater();
    beast.root.position.set(-6.3, top - 0.03, -2.2);
    beast.root.rotation.y = -0.2;

    g.add(antHill(r, { y: top }));

    // the ring path
    const ring = new THREE.RingGeometry(14.0, 15.3, 44).rotateX(-Math.PI / 2);
    g.add(mesh(ring, C.path, { y: top + 0.06, cast: false }));

    g.add(zot(r, { x: -1.5, y: top, z: 9.2 }));

    // the ants' trail: across the lawn under the anteater's nose, then up the terrace
    const lawn = [[-12.4, 0, 3.4], [-9.5, 0, 4.5], [-6, 0, 4.0], [-2.5, 0, 4.9], [1, 0, 4.4], [3.6, 0, 4.4]];
    const curve = (points) => new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y + top + 0.08, z)));
    const climb = Array.from({ length: 41 }, (_, i) => onRamp(i / 40, RAMP.width * 0.5));
    const trail = curve([...lawn, ...climb, [HILL.x, HILL.height, HILL.z]]);
    trail.arcLengthDivisions = 600;
    const LENGTH = trail.getLength(), FOOT = curve([...lawn, climb[0]]).getLength();
    const STEPS = 400;
    const track = trail.getSpacedPoints(STEPS);

    // worn into the grass, with the hole they come from
    const worn = [];
    for (let i = 0; track[i].y < top + 0.1; i += 4) {
        const a = track[i], b = track[i + 4], w = 0.55;
        const side = (p, q, k) => { const l = Math.hypot(q.x - p.x, q.z - p.z); return [-(q.z - p.z) / l * w * k, (q.x - p.x) / l * w * k]; };
        const [ax, az] = side(a, b, 1), [bx, bz] = side(b, track[i + 8], 1);
        const y = top + 0.05;
        worn.push(a.x - ax, y, a.z - az, a.x + ax, y, a.z + az, b.x - bx, y, b.z - bz, a.x + ax, y, a.z + az, b.x + bx, y, b.z + bz, b.x - bx, y, b.z - bz);
    }
    const wornShape = new THREE.BufferGeometry();
    wornShape.setAttribute('position', new THREE.Float32BufferAttribute(worn, 3));
    wornShape.computeVertexNormals();
    g.add(mesh(wornShape, EARTH_LIGHT, { cast: false }));
    g.add(cyl(1.0, 1.5, 0.5, EARTH, { x: -12.8, y: top + 0.2, z: 3.3 }, 9));
    g.add(cyl(0.7, 0.7, 0.1, STRIPE, { x: -12.8, y: top + 0.46, z: 3.3 }, 8));

    // trees: tall ones behind, low ones to the sides
    const at = (deg, d) => ({ x: Math.cos(deg * Math.PI / 180) * d, z: -Math.sin(deg * Math.PI / 180) * d, y: top - 0.05 });
    for (const [deg, d, h] of [[80, 12, 8.2], [108, 12.4, 7.4], [122, 11.8, 8.4]]) g.add(eucalyptus(h, r, { ...at(deg, d), ry: r() * 6 }));
    for (const [deg, d, h] of [[97, 11.4, 4.6], [137, 11.8, 4.4], [64, 12.4, 4.2], [88, 16, 3.8], [-45, 16.2, 3.2]]) g.add(roundTree(h, { ...at(deg, d), ry: r() * 6 }));
    for (const [deg, d, h] of [[52, 16.2, 5.6], [44, 16.4, 4.6], [196, 17, 4.6], [216, 16.6, 5.0]]) g.add(palm(h, { ...at(deg, d), ry: r() * 6 }));

    for (const [deg, d, n, spread] of [[222, 12.4, 12, 1.2], [-58, 12.2, 10, 1.0], [-80, 16, 12, 1.2], [255, 16, 9, 1], [205, 16, 9, 1], [70, 16, 10, 1.1]]) g.add(poppies(n, spread, r, at(deg, d)));
    for (const [deg, d, s] of [[205, 19.4, 0.9], [201, 20.2, 0.5], [-38, 19.6, 0.8], [75, 19.4, 1], [128, 12.6, 0.8]]) {
        g.add(boulder(s, r, { ...at(deg, d), y: d > 17 ? 1.3 : top + 0.2 }));
    }

    bake(g);

    // ---- moving parts ----
    g.add(beast.root);

    // one spare ant rides on the tongue
    const ANTS = Math.ceil(LENGTH / ANT_GAP) + 1;
    const leg = (x, side, ry) => box(0.13, 0.13, 0.85, ANT, { x, y: 0.34, z: side * 0.55, ry: ry * side, rx: side * 0.5 });
    const ants = crowd([
        ball(0.52, ANT, { x: -0.72, y: 0.62, s: [1.25, 0.9, 1] }, 0),
        ball(0.33, ANT, { y: 0.55 }, 0),
        ball(0.4, ANT, { x: 0.6, y: 0.68 }, 0),
        ...[-1, 1].flatMap((side) => [
            leg(-0.2, side, -0.6), leg(0, side, 0), leg(0.2, side, 0.6),
            box(0.6, 0.1, 0.1, ANT, { x: 1.05, y: 1.0, z: side * 0.25, rz: 0.6, ry: -side * 0.4 }),
        ]),
    ], ANTS + 1);
    g.add(ants);

    // Match every lick to the ant that is there at the time. Ant number n sets
    // out at n * (CYCLE / PER_CYCLE) seconds; numbers repeat after PER_CYCLE.
    const eaten = new Array(PER_CYCLE).fill(Infinity); // how far each number gets
    const licks = LICKS.map(({ time, at: spot, miss }) => {
        const n = Math.round((time * ANT_SPEED - FOOT - spot) / ANT_GAP);
        const s = time * ANT_SPEED - n * ANT_GAP;
        if (!miss) eaten[((n % PER_CYCLE) + PER_CYCLE) % PER_CYCLE] = s;
        return { time, s, miss };
    });

    const spot = new THREE.Vector3(), tip = new THREE.Vector3();
    const onTrail = (s, out) => {
        const f = clamp01(s / LENGTH) * STEPS, k = Math.min(STEPS - 1, Math.floor(f));
        return out.copy(track[k]).lerp(track[k + 1], f - k);
    };
    const ANT_SIZE = 1.2;
    const antAt = new THREE.Object3D();
    antAt.rotation.order = 'YZX';
    function placeAnt(i, t) {
        const n = Math.floor(t * PER_CYCLE / CYCLE) - i, s = t * ANT_SPEED - n * ANT_GAP;
        const number = ((n % PER_CYCLE) + PER_CYCLE) % PER_CYCLE;
        const k = Math.min(STEPS - 1, Math.floor(clamp01(s / LENGTH) * STEPS));
        const a = track[k], b = track[k + 1];
        onTrail(s, antAt.position);
        antAt.position.y += Math.abs(Math.sin(t * 9 + n)) * 0.12;
        antAt.rotation.set(0, Math.atan2(a.z - b.z, b.x - a.x) + Math.sin(t * 9 + n) * 0.13, Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)));
        // pop out of one hole and into the other
        antAt.scale.setScalar(s > eaten[number] ? 0 : ANT_SIZE * clamp01(Math.min(s, LENGTH - s) / 1.2));
        antAt.updateMatrix();
        ants.setMatrixAt(i, antAt.matrix);
    }

    const pulse = (p, start, length) => (p > start && p < start + length ? Math.sin(Math.PI * (p - start) / length) : 0);

    function update(dt, t) {
        const p = t % CYCLE;
        const up = smooth(3.9, 5.2, p) * (1 - smooth(8.4, 9.8, p));   // nose follows the ants up the hill
        const look = smooth(0.0, 0.6, p) * (1 - smooth(1.2, 1.9, p)); // a glance at the viewer
        const pitch = lerp(HEAD_DOWN, HEAD_UP, up) + Math.sin(p * Math.PI * 1.6) * 0.012;
        const blink = Math.max(pulse(p, 0.4, 0.22), pulse(p, 1.4, 0.22), pulse(p, 4.6, 0.22), pulse(p, 8.8, 0.22));
        const earL = Math.sin(t * 24) * 0.3 * pulse(p, 1.0, 0.5) + Math.sin(t * 24) * 0.3 * pulse(p, 6.0, 0.4);
        const earR = Math.sin(t * 24) * 0.3 * pulse(p, 0.6, 0.5) + Math.sin(t * 24) * 0.3 * pulse(p, 8.1, 0.5);
        beast.pose(pitch, -0.16 * look - 0.1 * (1 - up), 0.5 + 0.5 * Math.sin(t * 1.7), t * 1.25, blink, earL, earR, Math.sin(t * 0.8) * 0.08);

        // the tongue follows its ant out, and brings it back
        let out = 0, caught = 0;
        for (let i = 0; i < licks.length; i++) {
            const { time, s, miss } = licks[i];
            const reach = pulse(p, time - LICK_TIME / 2, LICK_TIME);
            if (reach === 0) continue;
            out = miss ? reach * 0.65 : reach;
            onTrail(s + Math.min(0, p - time) * ANT_SPEED, spot);
            spot.y += 0.5;
            if (!miss && p > time) caught = Math.min(1, reach * 2);
        }
        beast.aim(spot, out, tip);

        for (let i = 0; i < ANTS; i++) placeAnt(i, t);
        antAt.position.set(tip.x, tip.y - 0.5, tip.z);
        antAt.rotation.set(0, t * 9, 0.4);
        antAt.scale.setScalar(ANT_SIZE * caught);
        antAt.updateMatrix();
        ants.setMatrixAt(ANTS, antAt.matrix);
        ants.instanceMatrix.needsUpdate = true;
    }
    update(0, 0);

    return { group: g, radius: RADIUS, update };
}
