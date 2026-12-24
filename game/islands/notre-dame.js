// Notre Dame: the Main Building with its Golden Dome, a small autumn quad in
// front of it and the spire of the Basilica to one side.

import * as THREE from 'three';
import { C, mat, mesh, box, cyl, cone, ball, group, islandBase, roundTree, rng, bake } from '../lib/kit.js';

const RADIUS = 24;
const PANE = 0x4d6474;       // window glass, dark enough to read from far away
const BRICK = 0xf0d79c;       // C.brick and C.brickDark, a little sunnier: the front is half in shade
const BRICK_DARK = 0xcfb07a;
const SLATE_DARK = 0x4a5865;
const DOME_Z = -5;           // the building sits a little back, leaving a lawn in front
const NAVY = 0x24466b;
const AUTUMN = [
    [0xdc8f48, 0xc4743a],    // orange
    [0xc9614a, 0xab4c3c],    // red
    [0xdfb555, 0xc7973f],    // yellow
];

// ---------------------------------------------------------------------------
// Small local building helpers
// ---------------------------------------------------------------------------

// A box whose top is smaller than its bottom: mansard roofs. Sits on y = 0.
function frustum(w, d, h, inset, color, o) {
    const geometry = new THREE.BoxGeometry(w, h, d);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
        if (p.getY(i) > 0) {
            p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * inset);
            p.setZ(i, p.getZ(i) - Math.sign(p.getZ(i)) * inset);
        }
    }
    geometry.translate(0, h / 2, 0);
    geometry.computeVertexNormals();
    return mesh(geometry, color, o);
}

// A gable: triangle of width w and height h facing +Z, d deep. Sits on y = 0.
function gable(w, h, d, color, o) {
    const x = w / 2, z = d / 2;
    const A = [-x, 0, z], B = [x, 0, z], T = [0, h, z];
    const a = [-x, 0, -z], b = [x, 0, -z], t = [0, h, -z];
    const tris = [A, B, T, b, a, t, B, b, t, B, t, T, a, A, T, a, T, t, a, b, B, a, B, A];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
    geometry.computeVertexNormals();
    return mesh(geometry, color, o);
}

// A four-sided spire roof with its sides square to the axes. Sits on y = 0.
const spire = (w, h, color, o = {}) =>
    cone(w * Math.SQRT1_2, h, color, { ...o, y: (o.y ?? 0) + h / 2, ry: Math.PI / 4 }, 4);

// A tall window facing +Z with a pale surround and a little hood.
const tallWindow = (w, h, o) => group(o,
    box(w + 0.22, h + 0.2, 0.1, C.parchment, {}),
    box(w, h, 0.18, PANE, {}),
    box(w + 0.4, 0.16, 0.28, BRICK_DARK, { y: h / 2 + 0.14 }),
);

// n evenly spaced windows on one face of a block; ry picks the face.
function windowRow(n, width, dist, y, ry = 0, w = 0.56, h = 1.25) {
    const g = group({ ry });
    for (let i = 0; i < n; i++) {
        g.add(tallWindow(w, h, { x: ((i + 0.5) / n - 0.5) * width, y, z: dist }));
    }
    return g;
}

// A brick block with plinth, floor band, cornice, windows and a mansard roof.
function block({ x = 0, z = 0, w, d, h, roof = 1.7, inset = 0.8, front = 0, side = 0, rows = [1.55, 3.45] }) {
    const g = group({ x, z });
    g.add(
        box(w + 0.24, 0.6, d + 0.24, BRICK_DARK, { y: 0.3 }),
        box(w, h, d, BRICK, { y: h / 2 }),
        box(w + 0.14, 0.16, d + 0.14, BRICK_DARK, { y: 2.5 }),
        box(w + 0.44, 0.3, d + 0.44, C.parchment, { y: h }),
        frustum(w + 0.2, d + 0.2, roof, inset, C.slate, { y: h + 0.15 }),
        box(w + 0.36 - inset * 2, 0.16, d + 0.36 - inset * 2, SLATE_DARK, { y: h + 0.15 + roof }),
    );
    for (const y of rows) {
        if (front) g.add(windowRow(front, w - 0.3, d / 2, y), windowRow(front, w - 0.3, d / 2, y, Math.PI));
        if (side) {
            g.add(windowRow(side, d - 0.6, w / 2, y, Math.PI / 2), windowRow(side, d - 0.6, w / 2, y, -Math.PI / 2));
        }
    }
    return g;
}

const dormer = (o) => group(o,
    box(0.8, 0.9, 1.2, BRICK, { y: 0.45 }),
    box(0.42, 0.62, 0.12, PANE, { y: 0.46, z: 0.6 }),
    gable(1.1, 0.6, 1.4, SLATE_DARK, { y: 0.88 }),
);

// ---------------------------------------------------------------------------
// The Main Building (front faces +Z, ground at y = 0)
// ---------------------------------------------------------------------------
function mainBuilding() {
    const g = group();
    g.add(block({ w: 9, d: 8, h: 5.6, roof: 1.5, inset: 0.9, side: 4, rows: [1.6, 3.9] }));
    g.add(windowRow(5, 8.4, 4, 1.6, Math.PI), windowRow(5, 8.4, 4, 3.9, Math.PI));

    for (const s of [-1, 1]) {
        // wing, and the pavilion that ends it
        g.add(block({ x: s * 6, w: 4, d: 5.6, h: 4.7, roof: 1.5, front: 3 }));
        g.add(block({ x: s * 9, w: 3.2, d: 7.4, h: 4.95, roof: 2.3, inset: 0.95, front: 2, side: 4 }));
        for (const f of [0, Math.PI]) {
            g.add(group({ ry: f }, dormer({ x: s * 5.7, y: 4.95, z: 2.35 })));
            g.add(group({ ry: f }, dormer({ x: s * 9, y: 5.2, z: 3.2 })));
        }
        // finials on the pavilion roofs
        for (const z of [-2.4, 2.4]) g.add(cone(0.14, 0.9, C.goldLeaf, { x: s * 9, y: 7.9, z }, 4));

        // the pair of pointed towers either side of the entrance
        const tower = group({ x: s * 3.5, z: 4 },
            box(2.24, 0.6, 2.24, BRICK_DARK, { y: 0.3 }),
            box(2, 6.7, 2, BRICK, { y: 3.35 }),
            box(2.12, 0.16, 2.12, BRICK_DARK, { y: 2.75 }),
            box(2.4, 0.3, 2.4, C.parchment, { y: 6.7 }),
            spire(2.3, 2.7, C.slate, { y: 6.85 }),
            cone(0.12, 0.8, C.goldLeaf, { y: 9.75 }, 4),
        );
        for (const y of [1.6, 3.9]) tower.add(tallWindow(0.7, 1.4, { y, z: 1 }));
        tower.add(tallWindow(0.6, 0.8, { y: 5.7, z: 1 }));
        for (const f of [-1, 1]) {
            tower.add(tallWindow(0.6, 0.8, { x: f, y: 5.7, ry: f * Math.PI / 2 }));
        }
        g.add(tower);
    }

    // entrance bay with its gable
    g.add(
        box(5, 5.6, 1, BRICK, { y: 2.8, z: 4 }),
        box(5, 0.3, 1.3, C.parchment, { y: 5.62, z: 4 }),
        gable(4.6, 2.1, 1.6, BRICK, { y: 5.77, z: 3.7 }),
        gable(5.1, 2.4, 1.3, C.slate, { y: 5.8, z: 3.4 }),
        cyl(0.5, 0.5, 0.14, C.parchment, { y: 6.5, z: 4.53, rx: Math.PI / 2 }, 8),
        cyl(0.34, 0.34, 0.24, PANE, { y: 6.5, z: 4.53, rx: Math.PI / 2 }, 8),
    );
    g.add(windowRow(3, 4, 4.5, 4.1, 0, 0.62, 1.5));

    // porch: steps, columns, a flat roof with a rail, and the doors
    for (let i = 0; i < 4; i++) {
        const h = 0.22 * (4 - i);
        g.add(box(4.6 + i * 0.3, h, 2.3 + i * 0.42, i % 2 ? C.parchment : C.white, { y: h / 2, z: 5.3 + i * 0.21 }));
    }
    g.add(
        box(4.7, 0.3, 2, C.white, { y: 2.85, z: 5.5 }),
        box(4.7, 0.3, 0.14, C.parchment, { y: 3.15, z: 6.4 }),
        box(1.3, 1.6, 0.16, C.woodDark, { y: 1.68, z: 4.5 }),
    );
    for (const x of [-2.1, -0.95, 0.95, 2.1]) g.add(cyl(0.16, 0.2, 1.85, C.white, { x, y: 1.8, z: 6.2 }, 6));

    // the drum: octagonal base, windows between corner columns, cornice
    const turn = Math.PI / 8;    // put a flat side to the front
    g.add(
        cyl(3.5, 3.9, 1.5, BRICK, { y: 7.6, ry: turn }, 8),
        cyl(3.65, 3.65, 0.24, C.parchment, { y: 8.4, ry: turn }, 8),
        cyl(2.75, 2.75, 2.3, BRICK, { y: 9.6, ry: turn }, 8),
        cyl(3.45, 3.2, 0.34, C.white, { y: 10.75, ry: turn }, 8),
        cyl(3.1, 3.3, 0.3, C.parchment, { y: 11.05, ry: turn }, 8),
    );
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.add(group({ ry: a }, tallWindow(0.8, 1.35, { y: 9.5, z: 2.75 * Math.cos(turn) })));
        g.add(group({ ry: a + turn }, cyl(0.2, 0.22, 2.2, C.white, { y: 9.6, z: 2.95 }, 6)));
    }
    return g;
}

// ---------------------------------------------------------------------------
// The dome, lantern and statue: everything gilded, one mesh of its own so it
// can glow very slightly. Ground level is the same as mainBuilding().
// ---------------------------------------------------------------------------
function goldenDome() {
    const g = group();
    const y0 = 11.2;
    const profile = [
        [2.95, 0], [3.0, 0.55], [2.9, 1.2], [2.62, 1.9], [2.15, 2.6], [1.5, 3.2], [0.72, 3.62],
    ];
    const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
    g.add(mesh(new THREE.LatheGeometry(points, 16), C.goldLeaf, { y: y0, ry: Math.PI / 8 }));

    // raised ribs running up the dome
    for (let i = 0; i < 8; i++) {
        const rib = group({ y: y0, ry: ((i + 0.5) / 8) * Math.PI * 2 });
        for (let k = 0; k < profile.length - 1; k++) {
            const [r0, h0] = profile[k], [r1, h1] = profile[k + 1];
            const len = Math.hypot(r1 - r0, h1 - h0);
            rib.add(box(0.24 - k * 0.018, len + 0.08, 0.2, 0xf3d673, {
                y: (h0 + h1) / 2, z: (r0 + r1) / 2 + 0.02, rx: -Math.atan2(r0 - r1, h1 - h0),
            }));
        }
        g.add(rib);
    }

    // lantern and pedestal
    const top = y0 + 3.6;
    g.add(
        cyl(0.85, 0.95, 0.2, 0xf3d673, { y: top + 0.05 }, 8),
        cyl(0.5, 0.58, 0.75, C.goldLeaf, { y: top + 0.5 }, 8),
        cyl(0.72, 0.62, 0.16, 0xf3d673, { y: top + 0.93 }, 8),
    );
    // Mary: robe, mantle, head, and arms held a little open
    const s = top + 1;
    g.add(
        cyl(0.2, 0.42, 1.05, C.goldLeaf, { y: s + 0.52 }, 7),
        cyl(0.15, 0.31, 0.5, 0xf3d673, { y: s + 1.15 }, 7),
        ball(0.2, C.goldLeaf, { y: s + 1.55 }, 1),
        box(0.13, 0.55, 0.15, C.goldLeaf, { x: -0.31, y: s + 0.98, z: 0.1, rz: -0.55 }),
        box(0.13, 0.55, 0.15, C.goldLeaf, { x: 0.31, y: s + 0.98, z: 0.1, rz: 0.55 }),
    );

    const gilded = bake(g);
    gilded.material = mat(0xffffff, { vertexColors: true, emissive: 0x4a3000 });
    return g;
}

// ---------------------------------------------------------------------------
// The Basilica: a small nave and one slender spire, facing +Z
// ---------------------------------------------------------------------------
function basilica(o) {
    const g = group(o,
        box(3.1, 0.4, 6.7, BRICK_DARK, { y: 0.2, z: -1.4 }),
        box(2.9, 2.5, 6.5, BRICK, { y: 1.25, z: -1.4 }),
        gable(3.5, 2.1, 6.8, C.slate, { y: 2.5, z: -1.4 }),
        // bell tower
        box(1.75, 0.5, 1.75, BRICK_DARK, { y: 0.25, z: 2 }),
        box(1.5, 5, 1.5, BRICK, { y: 2.5, z: 2 }),
        box(1.75, 0.22, 1.75, C.parchment, { y: 5, z: 2 }),
        cone(0.95, 4.4, C.slate, { y: 7.3, z: 2, ry: Math.PI / 8 }, 8),
        box(0.1, 0.9, 0.1, C.goldLeaf, { y: 9.8, z: 2 }),
        box(0.5, 0.1, 0.1, C.goldLeaf, { y: 9.95, z: 2 }),
        box(0.7, 1.1, 0.14, C.woodDark, { y: 0.8, z: 2.75 }),
    );
    for (const x of [-1, 1]) {
        for (const z of [-1, 1]) g.add(spire(0.36, 0.9, C.slate, { x: x * 0.68, y: 5.1, z: 2 + z * 0.68 }));
        for (let i = 0; i < 4; i++) {
            g.add(tallWindow(0.42, 1.1, { x: x * 1.45, y: 1.4, z: -3.7 + i * 1.45, ry: x * Math.PI / 2 }));
        }
    }
    for (let i = 0; i < 4; i++) {
        g.add(group({ z: 2, ry: i * Math.PI / 2 }, tallWindow(0.5, 1.1, { y: 3.9, z: 0.75 })));
    }
    return g;
}

// ---------------------------------------------------------------------------
// The quad
// ---------------------------------------------------------------------------

// A roundTree in autumn colours (tint = one of AUTUMN, or undefined for green).
function tree(h, o, tint) {
    const t = roundTree(h, o);
    if (tint) {
        t.children[1].material = mat(tint[0]);
        t.children[2].material = mat(tint[1]);
    }
    return t;
}

// A flat path from (x0, z0) to (x1, z1); `y` differs per path so none are coplanar.
function path(x0, z0, x1, z1, width, y) {
    const dx = x1 - x0, dz = z1 - z0;
    return box(width, 0.2, Math.hypot(dx, dz), C.path, {
        x: (x0 + x1) / 2, y: y - 0.1, z: (z0 + z1) / 2, ry: Math.atan2(dx, dz), cast: false,
    });
}

const bench = (o) => group(o,
    box(1.5, 0.12, 0.5, C.wood, { y: 0.45 }),
    box(1.5, 0.4, 0.1, C.wood, { y: 0.8, z: -0.24, rx: -0.15 }),
    box(0.12, 0.45, 0.45, C.black, { x: -0.55, y: 0.22 }),
    box(0.12, 0.45, 0.45, C.black, { x: 0.55, y: 0.22 }),
);

const lamp = (o) => group(o,
    cyl(0.06, 0.1, 1.9, C.black, { y: 0.95 }, 5),
    ball(0.24, C.parchment, { y: 2.05 }, 0),
    cone(0.26, 0.2, C.black, { y: 2.3 }, 5),
);

// `edge(theta)` is the distance from the centre to the rim of the lawn.
function quad(rand, edge) {
    const g = group();
    const front = edge(Math.PI / 2);
    // the diagonals run through the round bed and on to the rim of the lawn
    const HUB = 8.1;
    const diagonal = (side, y) => {
        const dx = side * 0.8, dz = 0.6;
        let k = 0;
        while (Math.hypot(dx * k, HUB + dz * k) < edge(Math.atan2(HUB + dz * k, dx * k)) - 0.6) k += 0.1;
        return path(-side * 9.2, HUB - 6.9, dx * k, HUB + dz * k, 1.2, y);
    };
    g.add(
        path(0, 1, 0, front, 2, 0.1),
        diagonal(1, 0.06),
        diagonal(-1, 0.08),
        path(-12.5, 1.2, 11, 1.2, 1.2, 0.04),
        // round bed where the paths cross
        cyl(2.5, 2.5, 0.2, C.path, { y: 0.02, z: 8.1, cast: false }, 12),
        cyl(1.35, 1.45, 0.4, C.parchment, { y: 0.2, z: 8.1 }, 10),
        cyl(1.15, 1.15, 0.2, C.leafDark, { y: 0.38, z: 8.1 }, 10),
    );
    for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = 0.32 * Math.sqrt(i);
        g.add(ball(0.24, i % 3 ? C.gold : C.coral, { x: Math.cos(a) * r, y: 0.56, z: 8.1 + Math.sin(a) * r }, 0));
    }

    // steps down to the beach
    for (let i = 0; i < 4; i++) {
        g.add(box(2.4, 1.2, 0.5, i % 2 ? C.white : C.parchment, { y: -0.48 - i * 0.27, z: front + 0.2 + i * 0.48 }));
    }
    // clipped shrubs along the front of the building and beside the steps
    const shrubs = [
        [-9.6, 0.1], [-7.4, 0.1], [-5.3, 0.1], [5.3, 0.1], [7.4, 0.1], [9.6, 0.1],
        [-1.9, front - 0.7], [1.9, front - 0.7],
    ];
    for (const [x, z] of shrubs) {
        g.add(ball(0.55, C.leafDark, { x, y: 0.35, z, ry: rand.range(0, 6), s: [1.1, 0.95, 0.9] }, 0));
    }
    // a few boulders on the sand
    for (const [a, r] of [[0.5, 0.7], [0.58, 0.45], [2.35, 0.8], [2.45, 0.5], [3.6, 0.7], [5.4, 0.8]]) {
        const d = edge(a) * 1.14;
        g.add(ball(r, C.rock, { x: Math.cos(a) * d, y: -1, z: Math.sin(a) * d, ry: a * 7, s: [1.2, 0.8, 1] }, 0));
    }

    const trees = [
        // x, z, height, tint
        [-5.2, 11.4, 3.6, 0], [5.4, 11.2, 3.9, 1], [-9.4, 7.6, 4, 2], [9.6, 7.8, 4.3, 0],
        [11.8, 3.6, 3.8, -1], [6.3, 4.6, 3.1, 2], [-6.4, 4.6, 3.1, -1], [13.6, 0, 4.4, 1],
        [14.2, -5, 4, -1], [-10.6, 10.6, 3.3, 1], [-13.6, 9, 2.6, -1], [-14.6, -5.4, 4.2, 0], [-10, -11.6, 4.8, -1], [-4.6, -13.2, 4.6, 1],
        [1.4, -14, 4.4, -1], [6.6, -12.8, 5, 2], [11.4, -10.4, 4.6, 0],
    ];
    for (const [x, z, h, tint] of trees) {
        g.add(tree(h, { x, z, ry: rand.range(0, 6) }, AUTUMN[tint]));
    }
    g.add(
        bench({ x: -3.3, z: 7.9, ry: Math.PI / 2 }), bench({ x: 3.3, z: 7.9, ry: -Math.PI / 2 }),
        lamp({ x: -1.5, z: 4.6 }), lamp({ x: 1.5, z: 4.6 }), lamp({ x: -1.5, z: 12 }), lamp({ x: 1.5, z: 12 }),
    );
    return g;
}

// ---------------------------------------------------------------------------
// Moving parts. Each is a single mesh whose vertices are rewritten in place.
// ---------------------------------------------------------------------------
function dynamicMesh(triangles, material) {
    const geometry = new THREE.BufferGeometry();
    const attribute = new THREE.BufferAttribute(new Float32Array(triangles * 9), 3);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', attribute);
    const m = new THREE.Mesh(geometry, material);
    m.frustumCulled = false;
    m.userData.keep = true;
    return m;
}

function put(a, i, x, y, z) {
    a[i] = x; a[i + 1] = y; a[i + 2] = z;
    return i + 3;
}

// A navy flag with a gold band, flying towards +X from its pole.
function createFlag() {
    const N = 6, W = 2.3, H = 1.4;
    const bands = [0, 0.36, 0.64, 1];
    const m = dynamicMesh(N * 3 * 2, mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
    const colors = [];
    const navy = new THREE.Color(NAVY), gold = new THREE.Color(C.goldLeaf);
    for (let b = 0; b < 3; b++) {
        const c = b === 1 ? gold : navy;
        for (let i = 0; i < N * 6; i++) colors.push(c.r, c.g, c.b);
    }
    m.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    m.castShadow = true;
    const a = m.geometry.attributes.position.array;
    const swing = (u, t) => Math.sin(u * 5.5 - t * 4.2) * 0.3 * u;
    return {
        mesh: m,
        update(t) {
            let i = 0;
            for (let b = 0; b < 3; b++) {
                const y0 = -bands[b] * H, y1 = -bands[b + 1] * H;
                for (let k = 0; k < N; k++) {
                    const u0 = k / N, u1 = (k + 1) / N;
                    const z0 = swing(u0, t), z1 = swing(u1, t);
                    const d0 = -0.25 * u0 * u0, d1 = -0.25 * u1 * u1;
                    i = put(a, i, u0 * W, y0 + d0, z0);
                    i = put(a, i, u0 * W, y1 + d0, z0);
                    i = put(a, i, u1 * W, y1 + d1, z1);
                    i = put(a, i, u0 * W, y0 + d0, z0);
                    i = put(a, i, u1 * W, y1 + d1, z1);
                    i = put(a, i, u1 * W, y0 + d1, z1);
                }
            }
            m.geometry.attributes.position.needsUpdate = true;
        },
    };
}

// Three birds gliding in a slow circle around the dome.
function createBirds() {
    const birds = [
        { r: 7.2, y: 15.2, phase: 0, flap: 0 },
        { r: 8.1, y: 14.6, phase: -0.3, flap: 1.7 },
        { r: 6.9, y: 14.1, phase: -0.52, flap: 3.1 },
    ];
    const m = dynamicMesh(birds.length * 4, mat(C.white, { side: THREE.DoubleSide }));
    const a = m.geometry.attributes.position.array;
    return {
        mesh: m,
        update(t) {
            let i = 0;
            for (const b of birds) {
                const angle = b.phase - t * 0.32;
                const rx = Math.cos(angle), rz = Math.sin(angle);   // outward
                const fx = rz, fz = -rx;                            // forward
                const cx = rx * b.r, cz = rz * b.r;
                const cy = b.y + Math.sin(t * 0.7 + b.flap) * 0.3;
                const lift = 0.12 + Math.sin(t * 5 + b.flap) * 0.32;
                for (let s = -1; s <= 1; s += 2) {
                    // inner wing, then the tip
                    const mx = cx + rx * s * 0.5, mz = cz + rz * s * 0.5, my = cy + lift * 0.7;
                    i = put(a, i, cx + fx * 0.32, cy, cz + fz * 0.32);
                    i = put(a, i, cx - fx * 0.38, cy, cz - fz * 0.38);
                    i = put(a, i, mx + fx * 0.1, my, mz + fz * 0.1);
                    i = put(a, i, mx + fx * 0.1, my, mz + fz * 0.1);
                    i = put(a, i, cx - fx * 0.14, cy, cz - fz * 0.14);
                    i = put(a, i, cx + rx * s * 1.05 - fx * 0.2, cy + lift * 0.8, cz + rz * s * 1.05 - fz * 0.2);
                }
            }
            m.geometry.attributes.position.needsUpdate = true;
        },
    };
}

// A few leaves drifting down from the trees on the quad.
function createLeaves(rand) {
    const leaves = [];
    const sources = [[-5.2, 11.4], [5.4, 11.2], [-9.4, 7.6], [9.6, 7.8]];
    for (let i = 0; i < 12; i++) {
        const [x, z] = sources[i % sources.length];
        leaves.push({
            x: x + rand.range(-1.2, 1.2), z: z + rand.range(-1.2, 1.2),
            phase: rand(), speed: rand.range(0.09, 0.14), spin: rand.range(1.2, 2.4),
        });
    }
    const m = dynamicMesh(leaves.length * 2, mat(AUTUMN[0][0], { side: THREE.DoubleSide }));
    const a = m.geometry.attributes.position.array;
    return {
        mesh: m,
        update(t) {
            let i = 0;
            for (const l of leaves) {
                const k = (l.phase + t * l.speed) % 1;
                const size = 0.17 * Math.min(1, k * 8, (1 - k) * 8);   // grow in, shrink away
                const x = l.x + k * 1.6 + Math.sin(t * l.spin + l.phase * 9) * 0.35;
                const y = 0.15 + (1 - k) * 2.4;
                const z = l.z + Math.cos(t * l.spin * 0.8 + l.phase * 9) * 0.25;
                const c = Math.cos(t * l.spin) * size, s = Math.sin(t * l.spin) * size;
                i = put(a, i, x - c, y - s * 0.6, z - size);
                i = put(a, i, x + c, y + s * 0.6, z - size);
                i = put(a, i, x + c, y + s * 0.6, z + size);
                i = put(a, i, x - c, y - s * 0.6, z - size);
                i = put(a, i, x + c, y + s * 0.6, z + size);
                i = put(a, i, x - c, y - s * 0.6, z + size);
            }
            m.geometry.attributes.position.needsUpdate = true;
        },
    };
}

// ---------------------------------------------------------------------------
export function create() {
    const rand = rng(1842);    // the year the university was founded
    const base = islandBase({ radius: RADIUS, height: 2.2, seed: 11 });
    const g = base.group;

    const land = group({ y: base.topY });
    g.add(land);

    const edge = (theta) => base.topRadius * base.outline(theta) * 0.985;   // 0.985: the rim is a polygon
    const building = group({ z: DOME_Z, s: 0.94 }, mainBuilding(), goldenDome());
    const pole = group({ x: 9.2, z: 11 },
        cyl(0.3, 0.36, 0.3, C.parchment, { y: 0.15 }, 6),
        cyl(0.06, 0.1, 6, C.white, { y: 3 }, 5),
        ball(0.16, C.goldLeaf, { y: 6.05 }, 0),
    );
    land.add(building, basilica({ x: -13, z: 3.2 }), quad(rand, edge), pole);

    const flag = createFlag();
    flag.mesh.position.set(0.07, 5.85, 0);
    pole.add(flag.mesh);
    const birds = createBirds();
    building.add(birds.mesh);
    const leaves = createLeaves(rand);
    land.add(leaves.mesh);

    bake(g);

    const update = (dt, t) => {
        flag.update(t);
        birds.update(t);
        leaves.update(t);
    };
    update(0, 0);
    return { group: g, radius: RADIUS, update };
}
