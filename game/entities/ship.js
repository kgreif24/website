// The Pequod: a chunky three-masted whaler trimmed with whale ivory, plus the
// little harpoon she throws. The Rachel, who picks up the coffin at the very end,
// is the same ship in other colours.
//
//   const ship = createShip();
//   ship.update(dt, t, { speed, turn })   speed 0..1, turn -1..1 (+ = bow towards local +X)
//   ship.sink();                          gentle ~6 s sinking, then a coffin life-buoy bobs up
//   ship.coffinUp                         true once the buoy is afloat and has settled a little
//   ship.takeCoffin();                    somebody hoists the buoy aboard: it lifts and is gone
//   ship.reset();                         afloat again, instantly
//
//   const rachel = createRachel();        same thing; a little smaller, see RACHEL below
//
// The ship faces +Z with her origin on the waterline amidships. She rides the
// same waveHeight() the sea is drawn with, measured from wherever `group` is,
// so `t` should be the time given to the water. Whether the game keeps the
// group at y = 0 or lifts it with the waves makes no difference.
//
// Scene graph:  group
//                 boat    hull, masts, sails, pennant (rolls, pitches, sinks)
//                 foam    every flat patch of foam, draped over the waves
//                 drops   splashes and bubbles, only while sinking
//                 coffin  only after the ship has gone

import * as THREE from 'three';
import { C, mat, mesh, box, cyl, cone, ball, group as grp, rng, bake } from '../lib/kit.js';
import { waveHeight } from '../lib/stage.js';

// What sets one ship apart from another. `hull` runs from the rail down to the keel.
const PEQUOD = {
    name: 'pequod',
    hull: [0x68503a, C.sandstoneDark, 0x68503a, C.woodDark, C.woodDark],
    sail: C.sail, patch: C.sandstoneDark,
    pennant: 0xc93f2b, glow: 0x4a140c,
    ahab: true,
    boats: [[1, -1.9], [-1, -1.9], [-1, 2.2]], // [side, z]
};
// Black with a white band, under tanned sails. One of her whaleboats is missing:
// she was out looking for it when she found Ishmael instead.
const RACHEL = {
    name: 'rachel',
    hull: [C.black, C.white, C.black, C.black, C.brickDark],
    sail: 0xf08a5a, patch: 0xb5563a,
    pennant: C.white, glow: 0x3a3a38,
    ahab: false,
    boats: [[1, -1.9], [-1, -1.9]],
};

const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;

// ---------------------------------------------------------------------------
// Local building helpers
// ---------------------------------------------------------------------------

// A mesh from a list of quads [a, b, c, d] (counter-clockwise from outside).
function quads(list, color) {
    const p = [];
    for (const [a, b, c, d] of list) p.push(...a, ...b, ...c, ...a, ...c, ...d);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geometry.computeVertexNormals();
    return mesh(geometry, color);
}

// A square-section stick from point p to point q.
function beam(p, q, w, h, color) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    const m = box(w, h, len, color, { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, z: (p[2] + q[2]) / 2 });
    m.lookAt(q[0], q[1], q[2]);
    return m;
}

const mirror = (p) => [-p[0], p[1], p[2]];

// ---------------------------------------------------------------------------
// Hull. Stations from stern to bow: [z, half-width, on the quarterdeck?]
// ---------------------------------------------------------------------------
const STATIONS = [
    [-7.2, 1.6, 1], [-5.7, 2.0, 1], [-4.05, 2.2, 1], [-3.95, 2.2, 0], [-2, 2.32, 0], [0.2, 2.38, 0],
    [2.4, 2.32, 0], [4.2, 2.08, 0], [5.6, 1.62, 0], [6.5, 1.0, 0], [6.95, 0.16, 0],
];
const sheer = (z) => 1.25 + z * z * (z > 0 ? 0.019 : 0.012);
const deckY = (z, q) => sheer(z) + (q ? 1.0 : 0.12);
const railY = (z, q) => sheer(z) + (q ? 1.6 : 0.8);

function halfWidth(z) {
    for (let i = 1; i < STATIONS.length; i++) {
        const [z0, w0] = STATIONS[i - 1], [z1, w1] = STATIONS[i];
        if (z <= z1) return lerp(w0, w1, clamp01((z - z0) / (z1 - z0)));
    }
    return 0.16;
}

function buildHull(g, bandColor) {
    const r = rng(1851);
    // rows, top to bottom: rail, wale top, wale bottom, waterline, bilge, keel
    const wide = [0.97, 1, 1, 0.95, 0.66, 0.07];
    const bowIn = [0, 0.05, 0.1, 0.4, 0.95, 1.7];
    const sternIn = [0, 0.2, 0.3, 0.95, 1.5, 1.8];
    const pts = STATIONS.map(([z, w, q]) => {
        const s = sheer(z), ys = [railY(z, q), s + 0.12, s - 0.24, 0, -1.0, -1.65];
        const bow = smooth(3.5, 6.95, z), stern = smooth(-3.5, -7.2, z);
        return ys.map((y, k) => [
            w * wide[k] + (k > 2 ? r.range(-0.04, 0.04) : 0) * (w > 0.5 ? 1 : 0),
            y,
            z - bow * bowIn[k] + stern * sternIn[k],
        ]);
    });
    const n = pts.length;
    for (let k = 0; k < 5; k++) {
        const list = [];
        for (let i = 0; i < n - 1; i++) {
            const a = pts[i][k], b = pts[i + 1][k], c = pts[i + 1][k + 1], d = pts[i][k + 1];
            list.push([a, b, c, d], [mirror(b), mirror(a), mirror(d), mirror(c)]);
        }
        const s = pts[0], f = pts[n - 1];
        list.push([mirror(s[k]), s[k], s[k + 1], mirror(s[k + 1])]);  // transom
        list.push([f[k], mirror(f[k]), mirror(f[k + 1]), f[k + 1]]);  // stem
        g.add(quads(list, bandColor[k]));
    }

    // decks and the inside of the bulwarks
    const deck = [], inner = [];
    for (let i = 0; i < n - 1; i++) {
        const [z0, w0, q0] = STATIONS[i], [z1, w1, q1] = STATIONS[i + 1];
        if (q0 !== q1) continue;
        const x0 = Math.max(0.04, w0 * 0.97 - 0.14), x1 = Math.max(0.04, w1 * 0.97 - 0.14);
        const d0 = deckY(z0, q0), d1 = deckY(z1, q1), t0 = railY(z0, q0), t1 = railY(z1, q1);
        deck.push([[-x0, d0, z0], [-x1, d1, z1], [x1, d1, z1], [x0, d0, z0]]);
        inner.push([[x1, t1, z1], [x0, t0, z0], [x0, d0, z0], [x1, d1, z1]]);
        inner.push([[-x0, t0, z0], [-x1, t1, z1], [-x1, d1, z1], [-x0, d0, z0]]);
    }
    const x = 1.46;
    inner.push([[x, railY(-7.1, 1), -7.08], [-x, railY(-7.1, 1), -7.08], [-x, deckY(-7.1, 1), -7.08], [x, deckY(-7.1, 1), -7.08]]);
    g.add(quads(deck, 0xa9855b), quads(inner, C.wood));

    // quarterdeck bulkhead with a cabin door, and steps up to it
    const by = deckY(-4, 0), bt = deckY(-4, 1);
    g.add(box(4.1, bt - by + 0.1, 0.16, C.wood, { y: (by + bt) / 2, z: -4 }));
    g.add(box(4.1, 0.12, 0.26, C.white, { y: bt + 0.04, z: -3.98 }));
    g.add(box(0.6, 0.72, 0.1, C.woodDark, { x: -0.75, y: by + 0.36, z: -3.9 }));
    for (let i = 0; i < 3; i++) g.add(box(0.8, 0.22, 0.24, C.wood, { x: 0.9, y: by + 0.12 + i * 0.24, z: -3.35 - i * 0.2 }));

    // bone-white rail caps, with whale teeth standing in for belaying pins
    for (const m of [1, -1]) {
        for (let i = 0; i < n - 1; i++) {
            const a = pts[i][0], b = pts[i + 1][0];
            g.add(beam([a[0] * m, a[1] + 0.03, a[2] - 0.05], [b[0] * m, b[1] + 0.03, b[2] + 0.05], 0.32, 0.15, C.white));
        }
        for (let z = -6.8; z < 6; z += 0.8) {
            const q = z < -4;
            g.add(cone(0.15, 0.5, C.white, { x: m * halfWidth(z) * 0.97, y: railY(z, q) + 0.32, z }, 4));
        }
    }
    const s = pts[0][0];
    g.add(beam([-s[0], s[1] + 0.03, s[2]], [s[0], s[1] + 0.03, s[2]], 0.32, 0.15, C.white));

    // ivory stem post, stern windows, lantern, rudder
    const f = pts[n - 1];
    g.add(beam([0, f[0][1] + 0.35, f[0][2] + 0.12], [0, f[3][1], f[3][2] + 0.1], 0.3, 0.24, C.white));
    for (const wx of [-0.85, 0, 0.85]) {
        g.add(box(0.62, 0.62, 0.12, C.white, { x: wx, y: 2.55, z: -7.17, rx: 0.12 }));
        g.add(box(0.42, 0.42, 0.16, C.gold, { x: wx, y: 2.55, z: -7.18, rx: 0.12 }));
    }
    g.add(cyl(0.05, 0.05, 0.7, C.black, { y: 3.8, z: -7.2 }, 4), cyl(0.2, 0.16, 0.42, C.goldLeaf, { y: 4.2, z: -7.2 }, 6), cone(0.26, 0.2, C.black, { y: 4.5, z: -7.2 }, 6));
    g.add(box(0.16, 2.3, 0.75, C.wood, { y: -0.35, z: -6.2, rx: 0.3 }));
}

// ---------------------------------------------------------------------------
// What stands on deck
// ---------------------------------------------------------------------------
function buildDeck(g, ahab) {
    // tryworks: the brick furnace for boiling oil, two iron pots and two flues
    const ty = deckY(2.1, 0);
    g.add(box(1.9, 0.85, 1.35, C.coralDark, { y: ty + 0.42, z: 2.1 }));
    g.add(box(2.05, 0.14, 1.5, C.brickDark, { y: ty + 0.88, z: 2.1 }));
    for (const x of [-0.46, 0.46]) {
        g.add(cyl(0.38, 0.28, 0.3, C.black, { x, y: ty + 1.05, z: 2.35 }, 8));
        g.add(box(0.34, 0.75, 0.34, C.coralDark, { x, y: ty + 1.25, z: 1.7 }));
        g.add(box(0.42, 0.1, 0.42, C.black, { x, y: ty + 1.64, z: 1.7 }));
        g.add(box(0.4, 0.36, 0.08, C.black, { x, y: ty + 0.32, z: 2.79 }));
    }

    // hatch, oil casks, and the capstan forward
    g.add(box(1.5, 0.25, 1.2, C.woodDark, { y: deckY(-1.6, 0) + 0.12, z: -1.6 }));
    g.add(box(1.2, 0.1, 0.9, C.sepia, { y: deckY(-1.6, 0) + 0.28, z: -1.6 }));
    for (const [x, z] of [[1.5, -0.7], [1.55, -1.45], [-1.5, 0.9], [-1.55, -2.9]]) {
        g.add(cyl(0.24, 0.24, 0.62, C.trunk, { x, y: deckY(z, 0) + 0.31, z }, 7));
        g.add(cyl(0.27, 0.27, 0.18, C.sepia, { x, y: deckY(z, 0) + 0.31, z }, 7));
    }
    g.add(cyl(0.34, 0.24, 0.6, C.white, { y: deckY(5.4, 0) + 0.3, z: 5.3 }, 7));

    // the tiller: a sperm whale's narrow lower jaw, teeth and all
    const qy = deckY(-6.3, 1) + 0.5;
    g.add(beam([0, qy, -5.35], [0, qy + 0.1, -6.2], 0.2, 0.16, C.white));
    for (const m of [1, -1]) {
        g.add(beam([0, qy + 0.1, -6.1], [m * 0.42, qy + 0.18, -6.95], 0.15, 0.17, C.white));
        for (const z of [-5.5, -5.8, -6.1]) g.add(cone(0.05, 0.2, C.white, { x: m * 0.08, y: qy + 0.17, z }, 4));
    }
    g.add(cyl(0.12, 0.12, 0.6, C.woodDark, { y: qy - 0.25, z: -6.1 }, 6));

    if (!ahab) return;
    // Captain Ahab, steadied by the rail, one leg whalebone
    const ay = deckY(-5.5, 1) + 0.3;
    g.add(box(0.95, 0.3, 0.95, C.wood, { x: 1.1, y: ay - 0.15, z: -5.5 }));
    g.add(grp({ x: 1.1, y: ay, z: -5.5, ry: 0.35, s: 1.15 },
        box(0.17, 0.5, 0.2, C.black, { x: -0.14, y: 0.25 }),
        cyl(0.075, 0.05, 0.52, C.white, { x: 0.15, y: 0.26 }, 5),
        cyl(0.2, 0.34, 0.72, C.slate, { y: 0.8 }, 6),
        box(0.13, 0.52, 0.15, C.slate, { x: -0.32, y: 0.84, rz: -0.25 }),
        box(0.13, 0.52, 0.15, C.slate, { x: 0.34, y: 0.86, z: 0.12, rz: 0.35, rx: -0.5 }),
        ball(0.21, 0xe3b48c, { y: 1.33 }, 1),
        box(0.26, 0.17, 0.14, C.rock, { y: 1.22, z: 0.14 }),
        cyl(0.33, 0.33, 0.06, C.black, { y: 1.47 }, 7),
        cyl(0.19, 0.21, 0.32, C.black, { y: 1.64 }, 7)));
}

function whaleboat() {
    const g = new THREE.Group();
    const st = [[-1.65, 0.05], [-0.95, 0.4], [0, 0.54], [0.95, 0.4], [1.65, 0.05]];
    const top = (i) => [st[i][1], 0.5 + st[i][0] * st[i][0] * 0.09, st[i][0]];
    const low = (i) => [st[i][1] * 0.35, st[i][0] * st[i][0] * 0.05, st[i][0] * 0.88];
    const hull = [], inside = [];
    for (let i = 0; i < 4; i++) {
        const a = top(i), b = top(i + 1), c = low(i + 1), d = low(i);
        hull.push([a, b, c, d], [mirror(b), mirror(a), mirror(d), mirror(c)], [d, c, mirror(c), mirror(d)]);
        const e = [a[0], a[1] - 0.16, a[2]], f = [b[0], b[1] - 0.16, b[2]];
        inside.push([mirror(e), mirror(f), f, e]);
        g.add(beam(a, b, 0.13, 0.12, C.white), beam(mirror(a), mirror(b), 0.13, 0.12, C.white));
    }
    g.add(quads(hull, C.white), quads(inside, C.trunk));
    for (const z of [-0.7, 0, 0.7]) g.add(box(0.8, 0.07, 0.18, C.sandDark, { y: 0.45, z }));
    return g;
}

function buildBoats(g, boats) {
    for (const [m, z] of boats) {
        const x = halfWidth(z) + 0.72, y = railY(z, 0) + 0.12;
        const b = whaleboat();
        b.position.set(m * x, y, z);
        g.add(b);
        for (const dz of [-1.05, 1.05]) {
            const foot = [m * (halfWidth(z + dz) - 0.05), y - 0.4, z + dz];
            const knee = [foot[0] + m * 0.08, y + 1.35, z + dz], tip = [m * x, y + 1.6, z + dz];
            g.add(beam(foot, knee, 0.13, 0.13, C.white), beam(knee, tip, 0.13, 0.13, C.white));
            g.add(beam(tip, [m * x, y + 0.5, z + dz], 0.05, 0.05, C.woodDark));
        }
    }
}

// ---------------------------------------------------------------------------
// Masts and sails. Tiers: [foot y, head y, foot width, head width]
// ---------------------------------------------------------------------------
const BRACE = 0.32; // yards are swung round a little so the sails show from the side
const MASTS = [
    { z: 4.1, top: 12.5, tiers: [[3.9, 6.6, 5.4, 4.9], [6.9, 9.3, 4.7, 3.9], [9.6, 11.4, 3.7, 2.9]] },
    { z: 0.1, top: 14.2, tiers: [[4.2, 7.4, 6.0, 5.4], [7.7, 10.5, 5.2, 4.3], [10.8, 12.9, 4.1, 3.2]] },
    { z: -4.8, top: 10.9, tiers: [[5.7, 7.9, 4.2, 3.6], [8.2, 9.9, 3.4, 2.7]] },
];

function buildRig(g) {
    const cb = Math.cos(BRACE), sb = Math.sin(BRACE);
    for (const { z, top, tiers } of MASTS) {
        g.add(cyl(0.11, 0.25, top - 0.8, C.wood, { y: (top + 0.8) / 2, z }, 7));
        g.add(cyl(0.02, 0.1, 0.5, C.white, { y: top + 0.25, z }, 5));
        for (const [, y, , w] of tiers) {
            const h = w / 2 + 0.3;
            g.add(beam([-h * cb, y + 0.06, z + 0.22 + h * sb], [h * cb, y + 0.06, z + 0.22 - h * sb], 0.17, 0.17, C.woodDark));
        }
        // mast bands, a fighting top, and the lookout's hoops
        g.add(cyl(0.28, 0.28, 0.14, C.white, { y: 3.2, z }, 7));
        g.add(cyl(0.62, 0.42, 0.16, C.woodDark, { y: tiers[0][1] + 0.15, z: z - 0.12 }, 8));
        for (const x of [-0.27, 0.27]) {
            g.add(mesh(new THREE.TorusGeometry(0.27, 0.055, 4, 8), C.white, { x, y: top - 0.35, z, rx: Math.PI / 2 }));
        }
        // shrouds to the rails
        const hi = tiers[0][1] + 0.1, q = z < -4;
        for (const m of [1, -1]) {
            for (const dz of [-0.75, 0, 0.75]) {
                const zz = z - 0.35 + dz;
                g.add(beam([m * halfWidth(zz) * 0.96, railY(zz, q), zz], [m * 0.12, hi, z - 0.05], 0.06, 0.06, C.trunk));
            }
        }
        g.add(beam([0, hi, z], [0, top - 0.5, z - 0.12], 0.05, 0.05, C.trunk));
    }
    // crow's nest just under the main masthead
    g.add(cyl(0.5, 0.36, 0.6, C.woodDark, { y: 13.35, z: 0 }, 8), cyl(0.54, 0.54, 0.12, C.white, { y: 13.65, z: 0 }, 8));

    // bowsprit and the long stays that tie the mastheads together
    g.add(beam([0, 2.5, 5.9], [0, 4.35, 10.1], 0.26, 0.26, C.wood), beam([0, 4.3, 9.98], [0, 4.44, 10.3], 0.3, 0.3, C.white));
    const line = (p, q) => g.add(beam(p, q, 0.06, 0.06, C.trunk));
    line([0, 4.35, 10], [0, 11.8, 4.1]);
    line([0, 3.6, 8.4], [0, 9.0, 4.2]);
    line([0, 12.0, 4.0], [0, 13.4, 0.1]);
    line([0, 13.2, 0], [0, 10.4, -4.8]);
    line([0, 4.2, 9.8], [0, 0.6, 6.7]);
    // spanker boom and gaff over the quarterdeck
    g.add(beam([0, 4.25, -4.9], [0, 4.45, -8.5], 0.15, 0.15, C.woodDark), beam([0, 6.6, -4.9], [0, 7.5, -7.6], 0.13, 0.13, C.woodDark));
}

// All the canvas is one mesh. Each sail is a patch between four corners, pushed
// out in the middle; update() just varies how far.
function buildSails(sail, patch) {
    const base = [], push = [], phase = [], color = [];
    const NU = 5, NV = 4;
    const r = rng(77);
    const tint = new THREE.Color(), dark = new THREE.Color(patch);
    const addSail = (a, b, c, d, out, belly) => {  // a,b along the foot; d,c along the head
        const ph = r.range(0, TAU);
        const at = (i, j) => {
            const u = i / NU, v = j / NV;
            const k = belly * Math.sin(Math.PI * (0.06 + 0.88 * u)) * Math.sin(Math.PI * (0.16 + 0.84 * v));
            const p = [0, 1, 2].map((n) => lerp(lerp(a[n], b[n], u), lerp(d[n], c[n], u), v));
            return { p, k, w: ph + u * 1.7 };
        };
        const shade = r.range(0, 0.1);
        for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
            // canvas strips, each a touch different, and the odd darker patch
            tint.set(sail).lerp(dark, shade + (i % 2) * 0.05 + (r() < 0.05 ? 0.22 : 0));
            const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
            for (const n of [0, 1, 2, 0, 2, 3]) {
                base.push(...q[n].p);
                push.push(out[0] * q[n].k, out[1] * q[n].k, out[2] * q[n].k);
                phase.push(q[n].w);
                color.push(tint.r, tint.g, tint.b);
            }
        }
    };
    const cb = Math.cos(BRACE), sb = Math.sin(BRACE), out = [sb, 0, cb];
    for (const { z, tiers } of MASTS) {
        for (const [y0, y1, w0, w1] of tiers) {
            const at = (s, w, y) => [s * w / 2 * cb, y, z + 0.34 - s * w / 2 * sb];
            addSail(at(-1, w0, y0), at(1, w0, y0), at(1, w1, y1), at(-1, w1, y1), out, 0.24 * (y1 - y0) + 0.15);
        }
    }
    // two jibs and the spanker
    addSail([0, 4.4, 9.7], [0.5, 4.7, 6.6], [0, 9.9, 5.6], [0, 10.0, 5.5], [1, 0, 0], 0.5);
    addSail([0, 3.8, 8.1], [0.4, 4.0, 5.2], [0, 7.9, 4.95], [0, 8.0, 4.9], [1, 0, 0], 0.4);
    addSail([0, 4.4, -5.1], [0, 4.6, -8.3], [0, 7.35, -7.5], [0, 6.5, -5.1], [1, 0, 0], 0.4);

    const geometry = new THREE.BufferGeometry();
    const pos = new THREE.Float32BufferAttribute(base, 3);
    geometry.setAttribute('position', pos);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.computeVertexNormals();
    const m = mesh(geometry, mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
    m.userData.keep = true;
    m.frustumCulled = false;
    const count = pos.count, arr = pos.array;
    return {
        mesh: m,
        update(t, fill) {
            for (let i = 0; i < count; i++) {
                const k = fill * (1 + 0.13 * Math.sin(t * 1.3 + phase[i]) + 0.05 * Math.sin(t * 3.1 + phase[i] * 2.3));
                const o = i * 3;
                arr[o] = base[o] + push[o] * k;
                arr[o + 1] = base[o + 1] + push[o + 1] * k;
                arr[o + 2] = base[o + 2] + push[o + 2] * k;
            }
            pos.needsUpdate = true;
        },
    };
}

// A swallow-tailed streamer at the main top, blowing downwind like the sails.
function buildPennant(color, glow) {
    const N = 9, LEN = 3.6;
    const geometry = new THREE.BufferGeometry();
    const pos = new THREE.Float32BufferAttribute(new Float32Array((N + 1) * 6), 3);
    const index = [];
    for (let i = 0; i < N; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geometry.setAttribute('position', pos);
    geometry.setIndex(index);
    const m = mesh(geometry, mat(color, { side: THREE.DoubleSide, emissive: glow }), { y: 14.35, z: 0.1, ry: -0.65 });
    m.userData.keep = true;
    m.frustumCulled = false;
    const arr = pos.array;
    return {
        mesh: m,
        update(t) {
            for (let i = 0; i <= N; i++) {
                const u = i / N, o = i * 6;
                const x = Math.sin(u * 7 - t * 5.5) * 0.38 * u + Math.sin(u * 3 - t * 2.1) * 0.2 * u;
                const y = -0.35 * u * u + Math.sin(u * 5 - t * 4) * 0.08 * u;
                const h = 0.5 * (1 - 0.72 * u);
                arr[o] = arr[o + 3] = u * LEN;
                arr[o + 1] = y + h;
                arr[o + 4] = y - h;
                arr[o + 2] = arr[o + 5] = x;
            }
            pos.needsUpdate = true;
        },
    };
}

// ---------------------------------------------------------------------------
// Foam: a pool of lumpy discs and rings in one mesh, laid on the wave surface.
// ---------------------------------------------------------------------------
const BLOBS = 72, SIDES = 7, RINGS = 4, RING_SIDES = 32;

function buildFoam(surface) {
    const r = rng(9);
    const verts = BLOBS * (SIDES + 1) + RINGS * RING_SIDES * 2;
    const pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    const col = new THREE.BufferAttribute(new Float32Array(verts * 4).fill(1), 4);
    const index = [];
    const lump = Float32Array.from({ length: BLOBS * SIDES }, () => r.range(0.75, 1.15));
    const ringLump = Float32Array.from({ length: RINGS * RING_SIDES * 2 }, () => r.range(0.9, 1.1));
    for (let b = 0; b < BLOBS; b++) {
        const o = b * (SIDES + 1);
        for (let i = 0; i < SIDES; i++) index.push(o, o + 1 + ((i + 1) % SIDES), o + 1 + i);
    }
    const ring0 = BLOBS * (SIDES + 1);
    for (let k = 0; k < RINGS; k++) {
        const o = ring0 + k * RING_SIDES * 2;
        for (let i = 0; i < RING_SIDES; i++) {
            const a = o + i * 2, b = o + ((i + 1) % RING_SIDES) * 2;
            index.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', pos);
    geometry.setAttribute('color', col);
    geometry.setIndex(index);
    const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        color: C.foam, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.renderOrder = 2;
    m.frustumCulled = false;

    const p = pos.array, c = col.array;
    const put = (i, x, z, a, lift) => {
        p[i * 3] = x;
        p[i * 3 + 1] = surface(x, z) + lift;
        p[i * 3 + 2] = z;
        c[i * 4 + 3] = a;
    };
    return {
        mesh: m,
        blob(b, x, z, radius, alpha) {
            const o = b * (SIDES + 1), lift = 0.12 + (b % 8) * 0.006;
            if (alpha <= 0) radius = 0;
            put(o, x, z, alpha, lift);
            for (let i = 0; i < SIDES; i++) {
                const a = (i / SIDES) * TAU + b, rr = radius * lump[b * SIDES + i];
                put(o + 1 + i, x + Math.cos(a) * rr, z + Math.sin(a) * rr, alpha, lift);
            }
        },
        // an ellipse-ish band (rx, rz), `width` wide, centred on x, z
        ring(k, x, z, rx, rz, width, alpha) {
            const o = ring0 + k * RING_SIDES * 2;
            if (alpha <= 0) rx = rz = width = 0;
            for (let i = 0; i < RING_SIDES; i++) {
                const a = (i / RING_SIDES) * TAU, ca = Math.cos(a), sa = Math.sin(a);
                const l0 = 1 + 0.05 * Math.sin(a * 3 + k * 2) + 0.035 * Math.sin(a * 5 + k);
                const w = width * (2 * ringLump[k * RING_SIDES * 2 + i * 2 + 1] - 1);
                put(o + i * 2, x + ca * rx * l0, z + sa * rz * l0, alpha, 0.1);
                put(o + i * 2 + 1, x + ca * (rx * l0 + w), z + sa * (rz * l0 + w), alpha, 0.1);
            }
        },
        // the thin line of foam where the hull meets the water
        skirt(yaw, width, alpha) {
            const cy = Math.cos(yaw), sy = Math.sin(yaw), o = ring0;
            if (alpha <= 0) width = 0;
            for (let i = 0; i < RING_SIDES; i++) {
                const a = (i / RING_SIDES) * TAU, z = Math.cos(a) * 6.3, side = Math.sin(a);
                const hw = halfWidth(z) * 0.9 * Math.min(1, Math.abs(side) * 3) * Math.sign(side);
                const w = width * (3 * ringLump[i * 2 + 1] - 2);
                const X = hw + side * w, Z = z + Math.cos(a) * w;
                put(o + i * 2, hw * cy + z * sy, z * cy - hw * sy, alpha, 0.1);
                put(o + i * 2 + 1, X * cy + Z * sy, Z * cy - X * sy, alpha, 0.1);
            }
        },
        done() { pos.needsUpdate = true; col.needsUpdate = true; },
    };
}

// Queequeg's coffin, caulked and roped to serve as a life-buoy.
function buildCoffin() {
    const g = new THREE.Group();
    const outline = [[0.4, -1.6], [0.78, 0.65], [0.46, 1.6], [-0.46, 1.6], [-0.78, 0.65], [-0.4, -1.6]];
    const slab = (y0, y1, s, color) => {
        const at = ([x, z], y) => [x * s, y, z * s];
        const list = outline.map((a, i) => {
            const b = outline[(i + 1) % 6];
            return [at(b, y0), at(a, y0), at(a, y1), at(b, y1)];
        });
        const t = outline.map((q) => at(q, y1)), l = outline.map((q) => at(q, y0));
        list.push([t[0], t[5], t[4], t[1]], [t[1], t[4], t[3], t[2]], [l[1], l[4], l[5], l[0]], [l[2], l[3], l[4], l[1]]);
        return quads(list, color);
    };
    g.add(slab(-0.45, 0.35, 0.95, C.wood), slab(0.35, 0.5, 1.05, C.sandstoneDark));
    g.add(box(0.14, 0.06, 1.5, C.woodDark, { y: 0.52, z: 0.25 }), box(0.7, 0.06, 0.14, C.woodDark, { y: 0.52, z: 0.55 }));
    // life-lines looped along the sides
    for (const m of [1, -1]) {
        const p = [[0.5, 0.2, -1.4], [0.72, -0.05, -0.85], [0.72, 0.2, -0.3], [0.92, -0.05, 0.2], [0.86, 0.2, 0.65], [0.86, -0.05, 1.1], [0.55, 0.2, 1.5]];
        for (let i = 0; i < p.length - 1; i++) {
            g.add(beam([p[i][0] * m, p[i][1], p[i][2]], [p[i + 1][0] * m, p[i + 1][1], p[i + 1][2]], 0.1, 0.1, C.white));
        }
    }
    bake(g);
    return g;
}

// ---------------------------------------------------------------------------
// The sinking, in seconds after sink()
// ---------------------------------------------------------------------------
const SUNK_AT = 6.2;       // the masthead has just slipped under
const COFFIN_AT = 7.4;     // the life-buoy starts to rise
const COFFIN_UP_AT = 9.2;  // ... and by now it is bobbing about on the surface
const HOIST = 0.8;         // how long it takes to lift the life-buoy out of the water
const HIDE_SHIP_AT = 8.0;  // by now she is wholly below the opaque sea bed
//                 time, depth, bow-down, list, yaw
const SINK_KEYS = [
    [0, 0, 0, 0, 0],
    [1.2, -0.5, 0.05, 0.13, 0.04],
    [2.5, -2.6, 0.17, 0.3, 0.16],
    [3.8, -6.6, 0.24, 0.34, 0.36],
    [5.0, -11.0, 0.2, 0.26, 0.58],
    [6.0, -14.2, 0.14, 0.16, 0.74],
    [8.0, -23.5, 0.06, 0.06, 0.92],
];

// Smooth curve through column `c` of the key table (cubic Hermite).
function sinkCurve(c, T) {
    const K = SINK_KEYS, last = K.length - 1;
    if (T <= 0) return 0;
    if (T >= K[last][0]) return K[last][c];
    let i = 0;
    while (T > K[i + 1][0]) i++;
    const a = K[i], b = K[i + 1], h = b[0] - a[0], s = (T - a[0]) / h;
    const slope = (b[c] - a[c]) / h;
    const m0 = i === 0 ? 0 : (b[c] - K[i - 1][c]) / (b[0] - K[i - 1][0]);
    const m1 = i + 1 === last ? slope : (K[i + 2][c] - a[c]) / (K[i + 2][0] - a[0]);
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * a[c] + (s3 - 2 * s2 + s) * h * m0 + (3 * s2 - 2 * s3) * b[c] + (s3 - s2) * h * m1;
}

// ---------------------------------------------------------------------------
export function createShip(look = PEQUOD) {
    const group = new THREE.Group();
    group.name = look.name;

    const boat = new THREE.Group();
    boat.rotation.order = 'YXZ';
    group.add(boat);
    buildHull(boat, look.hull);
    buildDeck(boat, look.ahab);
    buildBoats(boat, look.boats);
    buildRig(boat);
    const sails = buildSails(look.sail, look.patch), pennant = buildPennant(look.pennant, look.glow);
    boat.add(sails.mesh, pennant.mesh);
    bake(boat);

    // Height of the sea at a point given in the group's own coordinates.
    const e = group.matrixWorld.elements;
    let now = 0;
    const surface = (x, z) =>
        (waveHeight(e[0] * x + e[8] * z + e[12], e[2] * x + e[10] * z + e[14], now) - e[13]) / e[5];

    const foam = buildFoam(surface);
    group.add(foam.mesh);

    const DROPS = 26;
    const drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat(C.foam), DROPS);
    drops.frustumCulled = false;
    drops.visible = false;
    group.add(drops);
    const m4 = new THREE.Matrix4();

    const coffin = buildCoffin();
    coffin.visible = false;
    group.add(coffin);

    // Fixed random numbers for the particles.
    const r = rng(41);
    const R = Float32Array.from({ length: 256 }, () => r());

    // Everything that changes over time lives here, so reset() has one job.
    // T = seconds since sink(), taken = seconds since takeCoffin(); negative before that.
    const S = { T: -1, taken: -1, speed: 0, turn: 0, travel: 0 };

    function poseBoat(t, T) {
        const lively = 0.55 + 0.45 * S.speed;
        const calm = T < 0 ? 1 : 1 - smooth(0, 3, T);
        const bow = surface(0, 5), stern = surface(0, -5), right = surface(2.5, 0), left = surface(-2.5, 0);
        let y = (bow + stern + right + left) / 4;
        let pitch = calm * (-(bow - stern) * 0.07 + Math.sin(t * 1.15) * 0.028 * lively - S.speed * 0.012);
        let roll = calm * ((right - left) * 0.12 + Math.sin(t * 0.83 + 1) * 0.045 * lively - S.turn * (0.05 + 0.08 * S.speed));
        let yaw = 0, x = 0, z = 0;
        if (T >= 0) {
            const shudder = smooth(0, 0.15, T) * (1 - smooth(0.5, 1.8, T));
            y += sinkCurve(1, T);
            pitch += sinkCurve(2, T);
            roll += -sinkCurve(3, T) + shudder * 0.022 * Math.sin(T * 27);
            yaw = sinkCurve(4, T);
            // Slide her sideways so the main mast always pierces the surface at
            // the origin: the pennant, the foam and the buoy then share one spot.
            const tip = -sinkCurve(1, T) / (Math.cos(pitch) * Math.cos(roll));
            const ux = -Math.sin(roll), uz = Math.cos(roll) * Math.sin(pitch);
            x = shudder * 0.07 * Math.sin(T * 31) - tip * (ux * Math.cos(yaw) + uz * Math.sin(yaw));
            z = -tip * (uz * Math.cos(yaw) - ux * Math.sin(yaw));
        }
        boat.position.set(x, y, z);
        boat.rotation.set(pitch, yaw, roll);
        boat.visible = T < HIDE_SHIP_AT;
        if (boat.visible) {
            sails.update(t, (0.72 + 0.4 * S.speed) * (T < 0 ? 1 : lerp(1, 0.45, smooth(0.5, 3, T))));
            pennant.update(t);
        }
    }

    function poseFoam(t, T) {
        const v = S.speed;
        // wake: two widening lines of foam astern, plus a churned middle
        for (let i = 0; i < 20; i++) {
            const a = (R[i] * 0.3 + i / 20 + S.travel * 0.16) % 1;
            const lane = (i % 3) - 1;
            const x = lane * (0.75 + a * 1.9) + (R[i + 20] - 0.5) * 0.7;
            const fade = Math.min(1, a * 8) * (1 - a) * smooth(0.02, 0.5, v);
            foam.blob(i, x, -6.0 - a * (3 + 8 * v), (0.55 + a * 0.85) * (0.6 + 0.5 * v), fade * 0.8);
        }
        // bow wave: curls away from the stem and slides back along the hull
        for (let i = 0; i < 20; i++) {
            const side = i % 2 ? 1 : -1;
            const a = (R[i + 40] * 0.15 + (i >> 1) / 10 + S.travel * 0.24) % 1;
            const z = 6.5 - a * 6.5;
            const x = side * (halfWidth(z) * 0.95 + 0.1 + a * 1.5 * v);
            const fade = Math.min(1, a * 9) * (1 - a) * smooth(0.05, 0.6, v);
            foam.blob(20 + i, x, z, (0.75 - a * 0.25) * (0.5 + 0.5 * v), fade * 0.95);
        }
        const sinking = T >= 0;
        const yaw = sinking ? sinkCurve(4, T) : 0;
        foam.skirt(yaw, sinking ? 0.45 + 0.5 * smooth(0, 1.5, T) : 0.4 + 0.15 * v + 0.06 * Math.sin(t * 1.7),
            0.5 * (sinking ? 1 - smooth(1.6, 3.2, T) : 1));

        // sinking: foam wells up round her, drawing in as less of her is left
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const foot = 1 - 0.75 * smooth(2.4, 5.6, T);
        const amount = sinking ? smooth(0.1, 1.4, T) * (1 - smooth(6.6, 9.2, T)) : 0;
        for (let i = 0; i < BLOBS - 40; i++) {
            let alpha = 0, x = 0, z = 0, rad = 0;
            if (amount > 0) {
                const life = T / (1.5 + R[i + 60] * 0.9) + R[i + 92];
                const n = Math.floor(life), a = life - n;
                const th = (i + R[(i + n * 7) % 256]) * 2.4;
                const q = R[(i * 3 + n * 11) % 256];
                const spread = lerp(0.1 + q, 0.72 + 0.4 * q, foot);
                const lx = Math.cos(th) * 3.1 * spread * lerp(foot, 1, 0.2), lz = Math.sin(th) * 7 * spread * foot;
                x = lx * cy + lz * sy;
                z = lz * cy - lx * sy;
                rad = (0.45 + a * 1.0) * (0.7 + 0.6 * R[i + 130]);
                alpha = amount * 0.62 * Math.sin(Math.PI * Math.sqrt(a));
            }
            foam.blob(40 + i, x, z, rad, alpha);
        }
        // after she is gone: two rings spread and fade, and the buoy gets its own
        for (let k = 0; k < 2; k++) {
            const a = clamp01((T - SUNK_AT + 0.2 - k * 1.1) / 4.2);
            const rad = 0.8 + 10 * (1 - (1 - a) * (1 - a));
            foam.ring(1 + k, 0, 0, rad, rad, 1.3 - 0.7 * a, a > 0 && a < 1 ? 0.7 * (1 - a) * Math.min(1, a * 10) : 0);
        }
        const c = smooth(COFFIN_AT + 0.4, COFFIN_AT + 1.4, T) * (1 - smooth(HOIST * 0.4, HOIST + 0.6, S.taken));
        foam.ring(3, 0, 0, 1.35 + 0.1 * Math.sin(t * 1.9), 1.35 + 0.1 * Math.sin(t * 1.9), 0.55, 0.5 * c);
        foam.done();
    }

    function poseDrops(T) {
        drops.visible = T >= 0 && T < 9.5;
        if (!drops.visible) return;
        const yaw = sinkCurve(4, T), cy = Math.cos(yaw), sy = Math.sin(yaw);
        const foot = 1 - 0.8 * smooth(2.4, 5.6, T);
        const amount = smooth(0.2, 1.2, T) * (1 - smooth(6.8, 9.2, T));
        for (let i = 0; i < DROPS; i++) {
            const splash = i < 11;
            const life = T / ((splash ? 1.0 : 1.3) + R[i + 10] * 0.5) + R[i + 170];
            const n = Math.floor(life), a = life - n;
            const th = (i + R[(i + n * 5) % 256]) * 2.4;
            const spread = lerp(0.25 + R[(i * 3 + n * 11) % 256], 1, foot);
            const lx = Math.cos(th) * 2.9 * spread * lerp(foot, 1, 0.2), lz = Math.sin(th) * 6.6 * spread * foot;
            const x = lx * cy + lz * sy, z = lz * cy - lx * sy;
            let size, y;
            if (splash) {          // a lazy little plop up and back
                size = 0.3 * (0.6 + 0.6 * R[i + 200]) * Math.sin(Math.PI * a);
                y = 4 * a * (1 - a) * (0.9 + 1.1 * R[i + 210]);
            } else {               // a bubble swells on the surface and is gone
                size = 0.36 * (0.5 + 0.7 * R[i + 200]) * smooth(0, 0.7, a) * (1 - smooth(0.88, 1, a));
                y = 0.08;
            }
            size *= amount;
            m4.makeScale(size, size, size);
            m4.setPosition(x * (1 + 0.12 * a), surface(x, z) + y, z * (1 + 0.12 * a));
            drops.setMatrixAt(i, m4);
        }
        drops.instanceMatrix.needsUpdate = true;
    }

    function poseCoffin(t, T) {
        coffin.visible = T >= COFFIN_AT && S.taken < HOIST;
        if (!coffin.visible) return;
        const s = T - COFFIN_AT, hoist = clamp01(S.taken / HOIST);
        // rises from under the sea bed, bobs right up, and settles
        const rise = s < 0.8 ? lerp(-9.5, 0, s / 0.8) : 1.5 * Math.exp(-(s - 0.8) * 0.95) * Math.sin((s - 0.8) * 4.2);
        const settle = Math.exp(-s * 0.9);
        const slopeZ = surface(0, 1.5) - surface(0, -1.5), slopeX = surface(0.8, 0) - surface(-0.8, 0);
        coffin.position.set(0, surface(0, 0) + 0.2 + rise + 0.08 * Math.sin(t * 1.9) + 2.6 * hoist * hoist, 0);
        coffin.scale.setScalar(Math.max(0.01, 1 - hoist * hoist * hoist));
        coffin.rotation.set(-1.1 * settle - slopeZ * 0.33 + 0.07 * Math.sin(t * 1.4), 0.95 + s * 0.06, slopeX * 0.6 + 0.09 * Math.sin(t * 1.1 + 2));
    }

    function pose(t) {
        now = t;
        group.updateWorldMatrix(true, false);
        poseBoat(t, S.T);
        poseFoam(t, S.T);
        poseDrops(S.T);
        poseCoffin(t, S.T);
    }

    function update(dt, t, state) {
        if (S.T >= 0) S.T += dt;
        if (S.taken >= 0) S.taken += dt;
        const afloat = S.T < 0;
        const speed = afloat && state && state.speed ? clamp01(state.speed) : 0;
        const turn = afloat && state && state.turn ? Math.max(-1, Math.min(1, state.turn)) : 0;
        S.speed += (speed - S.speed) * (1 - Math.exp(-dt * 1.8));
        S.turn += (turn - S.turn) * (1 - Math.exp(-dt * 2.2));
        S.travel += dt * (0.4 + 1.6 * S.speed);
        pose(t);
    }

    pose(0);

    return {
        group,
        length: 15,
        radius: 5,
        update,
        sink() { if (S.T < 0) S.T = 0; },
        takeCoffin() { if (S.taken < 0) S.taken = 0; },
        reset() {
            S.T = S.taken = -1;
            S.speed = S.turn = S.travel = 0;
            pose(now);
        },
        get sinking() { return S.T >= 0; },
        get sunk() { return S.T >= SUNK_AT; },
        get coffin() { return coffin.visible; },
        get coffinUp() { return S.T >= COFFIN_UP_AT; },
    };
}

export function createRachel() {
    const ship = createShip(RACHEL);
    ship.group.scale.setScalar(0.9);
    return ship;
}

// ---------------------------------------------------------------------------
// A harpoon, 3 units long, pointing +Z, origin at its middle.
// ---------------------------------------------------------------------------
export function createHarpoon() {
    const g = new THREE.Group();
    const along = Math.PI / 2;
    g.add(cyl(0.065, 0.08, 1.75, C.wood, { z: -0.6, rx: along }, 6));
    g.add(cyl(0.1, 0.1, 0.16, C.sandDark, { z: 0.24, rx: along }, 6));
    g.add(cyl(0.035, 0.05, 0.85, C.black, { z: 0.65, rx: along }, 5));
    // a flat arrowhead with two swept-back barbs
    g.add(mesh(new THREE.ConeGeometry(0.2, 0.5, 4), C.black, { z: 1.25, rx: along, s: [1, 1, 0.45] }));
    for (const m of [1, -1]) g.add(beam([m * 0.05, 0, 1.2], [m * 0.27, 0, 0.88], 0.09, 0.08, C.black));
    // rope: a few turns round the shaft and a loose end
    g.add(cyl(0.12, 0.12, 0.22, C.sandDark, { z: -1.0, rx: along }, 6));
    const p = [[0, -0.1, -1.05], [0.08, -0.26, -1.35], [-0.04, -0.3, -1.7], [0.1, -0.24, -2.0]];
    for (let i = 0; i < 3; i++) g.add(beam(p[i], p[i + 1], 0.08, 0.08, C.sandDark));
    bake(g);
    return { group: g };
}
