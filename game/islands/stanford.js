// Stanford: Hoover Tower, a corner of the Main Quad, and a short Palm Drive.

import * as THREE from 'three';
import { C, mesh, group, box, cyl, cone, ball, rng, islandBase, palm, roundTree, bake } from '../lib/kit.js';

const RADIUS = 24;            // collision radius
const LAND = 23.2;            // a touch smaller, so the wobbly beach stays inside it
const TOWER_Z = -4;

// Colours only this island needs.
const GRASS = 0xa9b768;      // dry California gold-green
const LAWN = 0x86ae5e;
const WINDOW = 0x6b5a4c;     // warm dark behind the window strips
const ROOF_DARK = 0xa84a34;
const CARDINAL = 0xb3262e;

// ---------------------------------------------------------------------------
// Local shapes
// ---------------------------------------------------------------------------

// Points of a round-headed opening, anticlockwise from bottom right to bottom left.
function archPoints(cx, w, sill, spring, steps = 6) {
    const points = [[cx + w / 2, sill]];
    for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI;
        points.push([cx + Math.cos(a) * w / 2, spring + Math.sin(a) * w / 2]);
    }
    points.push([cx - w / 2, sill]);
    return points.map(([x, y]) => new THREE.Vector2(x, y));
}

function extrude(shape, depth) {
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

// A wall standing on y = 0 with n round-headed openings; it faces +-Z.
function archWall(w, h, depth, { n, arch, spring, sill = 0, pitch = w / n }, color, o) {
    const centres = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * pitch);
    let shape;
    if (sill > 0) {
        shape = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]].map((p) => new THREE.Vector2(...p)));
        for (const c of centres) shape.holes.push(new THREE.Path(archPoints(c, arch, sill, spring)));
    } else {
        const outline = [new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2, h), new THREE.Vector2(-w / 2, h), new THREE.Vector2(-w / 2, 0)];
        for (const c of centres) outline.push(...archPoints(c, arch, 0, spring).reverse());
        shape = new THREE.Shape(outline);
    }
    return mesh(extrude(shape, depth), color, o);
}

// A solid round-headed panel (door or window) standing on y = 0.
const archPanel = (w, spring, depth, color, o) =>
    mesh(extrude(new THREE.Shape(archPoints(0, w, 0, spring)), depth), color, o);

// Four copies of a thing, one per face of a square tower.
function fourSides(make) {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) g.add(group({ ry: i * Math.PI / 2 }, make(i)));
    return g;
}

// Hipped roof: eaves w x d at y = 0, ridge along x at y = h. `hip` = 0 gives a gable.
function hipRoof(w, d, h, hip, color, o) {
    const x = w / 2, z = d / 2, r = Math.max(x - hip, 0);
    const a = [-x, 0, z], b = [x, 0, z], c = [x, 0, -z], e = [-x, 0, -z], p = [-r, h, 0], q = [r, h, 0];
    const tris = [a, b, q, a, q, p, c, e, p, c, p, q, b, c, q, e, a, p, a, e, c, a, c, b];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
    geometry.computeVertexNormals();
    return mesh(geometry, color, o);
}

// ---------------------------------------------------------------------------
// Hoover Tower, standing on y = 0, about 21 units tall
// ---------------------------------------------------------------------------
function hooverTower() {
    const g = new THREE.Group();

    // base block, with the arched entrance at the front
    g.add(box(9.8, 0.5, 9.2, C.sandstoneDark, { y: 0.25 }));
    g.add(box(8.8, 3.6, 8.2, C.sandstone, { y: 1.8 }));
    g.add(box(9.2, 0.35, 8.6, C.sandstoneDark, { y: 3.7 }));
    for (const s of [-1, 1]) {
        for (const x of [2.5, 3.6]) {
            g.add(archPanel(0.7, 1.5, 0.1, WINDOW, { x: s * x, y: 1.2, z: 4.12 }));
            g.add(archPanel(0.7, 1.5, 0.1, WINDOW, { x: s * x, y: 1.2, z: -4.12 }));
        }
    }
    g.add(archWall(3.5, 4.2, 0.7, { n: 1, arch: 1.9, spring: 2.3 }, C.sandstone, { z: 4.3 }));
    g.add(box(4, 0.35, 1.1, C.sandstoneDark, { y: 4.35, z: 4.3 }));
    g.add(archPanel(1.9, 2.3, 0.1, C.woodDark, { y: 0.05, z: 4.15 }));
    g.add(box(0.1, 2.9, 0.1, C.sandstoneDark, { y: 1.75, z: 4.22 }));
    for (let i = 0; i < 3; i++) g.add(box(3.8 + i * 0.6, 0.5 - i * 0.16, 0.5, C.sandstone, { y: (0.5 - i * 0.16) / 2, z: 4.85 + i * 0.45 }));

    // everything above the base is drawn wide, then slimmed a little here
    const upper = group({ y: -0.4, s: [0.88, 0.97, 0.88] });
    g.add(upper);

    // stepped shoulder
    upper.add(box(7, 1.3, 7, C.sandstone, { y: 4.9 }));
    upper.add(box(7.3, 0.25, 7.3, C.sandstoneDark, { y: 5.6 }));

    // shaft: a dark core behind tall round-headed window strips
    const y0 = 5.6, shaftH = 8.6;
    upper.add(box(4.5, shaftH, 4.5, WINDOW, { y: y0 + shaftH / 2 }));
    upper.add(fourSides((i) => {
        const w = i % 2 ? 4.5 : 5.2;
        const face = group({ z: 2.4 });
        face.add(archWall(w, shaftH, 0.4, { n: 3, arch: 0.72, spring: 7.5, sill: 0.7, pitch: 1.12 }, C.sandstone, { y: y0 }));
        for (let k = 0; k < 4; k++) face.add(box(3, 0.3, 0.12, C.sepia, { y: y0 + 2.2 + k * 1.5, z: -0.1 }));
        return face;
    }));
    // corner piers
    for (const x of [-1, 1]) for (const z of [-1, 1]) upper.add(box(0.95, shaftH, 0.95, C.sandstone, { x: x * 2.3, y: y0 + shaftH / 2, z: z * 2.3 }));

    // cornice, parapet and corner pinnacles
    const y1 = y0 + shaftH;
    upper.add(box(6, 0.35, 6, C.sandstoneDark, { y: y1 + 0.17 }));
    upper.add(box(5.6, 0.45, 5.6, C.sandstone, { y: y1 + 0.55 }));
    for (const x of [-1, 1]) {
        for (const z of [-1, 1]) {
            upper.add(box(0.7, 1.1, 0.7, C.sandstone, { x: x * 2.4, y: y1 + 1.2, z: z * 2.4 }));
            upper.add(cone(0.55, 0.9, C.roofRed, { x: x * 2.4, y: y1 + 2.2, z: z * 2.4, ry: Math.PI / 4 }, 4));
        }
    }

    // belfry: tall arches on every side in front of a dark core
    const y2 = y1 + 0.75, belfryH = 3.1;
    upper.add(fourSides((i) => archWall(i % 2 ? 3.3 : 4, belfryH, 0.35, { n: 3, arch: 0.74, spring: 2.1, sill: 0.35, pitch: 1.06 }, C.sandstone, { y: y2, z: 1.825 })));
    upper.add(box(2.6, belfryH, 2.6, WINDOW, { y: y2 + belfryH / 2 }));
    const y3 = y2 + belfryH;
    upper.add(box(4.6, 0.35, 4.6, C.sandstoneDark, { y: y3 + 0.17 }));
    for (const x of [-1, 1]) for (const z of [-1, 1]) upper.add(cone(0.32, 0.9, C.sandstone, { x: x * 1.95, y: y3 + 0.8, z: z * 1.95, ry: Math.PI / 4 }, 4));

    // drum, red-tile dome, lantern and finial
    const y4 = y3 + 0.35;
    upper.add(cyl(1.85, 1.95, 0.6, C.sandstone, { y: y4 + 0.3 }, 12));
    const profile = [[2.15, 0], [2.1, 0.45], [1.85, 1.0], [1.4, 1.5], [0.8, 1.85], [0.4, 1.98]];
    upper.add(mesh(new THREE.LatheGeometry([[0, 0], ...profile].map((p) => new THREE.Vector2(...p)), 12), C.roofRed, { y: y4 + 0.6 }));
    const y5 = y4 + 2.5;
    upper.add(cyl(0.42, 0.5, 0.75, C.sandstone, { y: y5 + 0.35 }, 8));
    upper.add(cone(0.62, 0.6, C.roofRed, { y: y5 + 1.0 }, 8));
    upper.add(ball(0.2, C.goldLeaf, { y: y5 + 1.4 }, 1));
    return g;
}

// ---------------------------------------------------------------------------
// Main Quad arcade: runs along x, arches facing +Z, standing on y = 0
// ---------------------------------------------------------------------------
const ARCADE_H = 2.5;

function arcade(length, n, o) {
    const g = group(o);
    const depth = 2.8;
    g.add(box(length, 0.25, depth + 0.5, C.sandstoneDark, { y: 0.125 }));
    g.add(archWall(length, ARCADE_H, 0.45, { n, arch: length / n * 0.66, spring: 1.45 }, C.sandstone, { z: depth / 2 - 0.22 }));
    g.add(box(length, ARCADE_H, 0.4, C.sandstoneDark, { y: ARCADE_H / 2, z: -depth / 2 + 0.2 }));
    g.add(hipRoof(length, depth + 0.9, 1.15, 0, C.roofRed, { y: ARCADE_H }));
    g.add(box(length, 0.16, 0.3, ROOF_DARK, { y: ARCADE_H + 1.14 }));
    return g;
}

// A square pavilion with an arch on each side and a pyramid roof.
function pavilion(size, h, o) {
    const g = group(o);
    g.add(box(size + 0.4, 0.3, size + 0.4, C.sandstoneDark, { y: 0.15 }));
    g.add(box(size, h, size, C.sandstone, { y: h / 2 }));
    g.add(fourSides(() => archPanel(1.5, 1.6, 0.1, WINDOW, { y: 0.3, z: size / 2 + 0.02 })));
    g.add(box(size + 0.3, 0.25, size + 0.3, C.sandstoneDark, { y: h }));
    g.add(hipRoof(size + 0.9, size + 0.9, 1.6, size / 2 + 0.45, C.roofRed, { y: h + 0.12 }));
    g.add(ball(0.2, ROOF_DARK, { y: h + 1.75 }, 0));
    return g;
}

// ---------------------------------------------------------------------------
// The Oval's flower bed: a red block S on a green lawn
// ---------------------------------------------------------------------------
function flowerBed(o) {
    const g = group(o);
    const r = rng(11);
    g.add(cyl(1, 1, 0.3, C.sandstone, { y: 0.1, s: [2.9, 1, 2.5] }, 20));
    g.add(cyl(1, 1, 0.3, LAWN, { y: 0.17, s: [2.65, 1, 2.25] }, 20));
    const rows = ['.#####.', '##...##', '##.....', '.#####.', '.....##', '##...##', '.#####.'];
    rows.forEach((row, j) => [...row].forEach((cell, i) => {
        if (cell === '#') g.add(ball(r.range(0.29, 0.36), CARDINAL, { x: (i - 3) * 0.42, y: 0.42, z: (j - 3) * 0.5, ry: r() * 3 }, 0));
    }));
    return g;
}

// ---------------------------------------------------------------------------
// Birds: two flapping wings each, circling the tower
// ---------------------------------------------------------------------------
function makeBird() {
    const bird = new THREE.Group();
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.3, 1.0, 0, -0.15, 0, 0, -0.3], 3));
    wing.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({ color: C.white, flatShading: true, side: THREE.DoubleSide });
    const left = mesh(wing, material, { cast: false, receive: false });
    const right = mesh(wing, material, { cast: false, receive: false, s: [-1, 1, 1] });
    bird.add(left, right);
    bird.userData.keep = true;
    return { bird, left, right };
}

export function create() {
    const base = islandBase({ radius: LAND, height: 2.4, seed: 8, grass: GRASS, sides: 22 });
    const g = base.group;
    const top = base.topY;
    const r = rng(1891); // the year the university opened

    const tower = hooverTower();
    tower.position.set(0, top, TOWER_Z);
    g.add(tower);

    // the quad: wings either side of the tower, turning forwards round a court
    const qx = 12.6, qz = TOWER_Z - 0.6;
    for (const s of [-1, 1]) {
        g.add(arcade(6.9, 4, { x: s * 7.5, y: top, z: qz }));
        g.add(pavilion(3.5, 3.3, { x: s * qx, y: top, z: qz }));
        g.add(arcade(6.8, 4, { x: s * qx, y: top, z: qz + 5.1, ry: -s * Math.PI / 2 }));
        g.add(pavilion(3.1, 3.0, { x: s * qx, y: top, z: qz + 9.9 }));
        // paved court with a round planted bed
        g.add(box(6.4, 0.12, 7.6, C.path, { x: s * 7.9, y: top + 0.04, z: qz + 5.4 }));
        g.add(cyl(1.6, 1.7, 0.35, C.sandstoneDark, { x: s * 8, y: top + 0.2, z: qz + 5.4 }, 12));
        g.add(cyl(1.35, 1.35, 0.2, LAWN, { x: s * 8, y: top + 0.36, z: qz + 5.4 }, 12));
        g.add(roundTree(3.4, { x: s * 8, y: top + 0.4, z: qz + 5.4, ry: r() * 6 }));
    }

    // Palm Drive, the Oval and the steps down to the beach
    const ovalZ = 7;
    g.add(box(4.4, 0.12, 4, C.path, { y: top + 0.05, z: 3.4 }));
    g.add(cyl(1, 1, 0.12, C.path, { y: top + 0.06, z: ovalZ, s: [4.3, 1, 3.7] }, 20));
    const front = base.outline(Math.PI / 2);
    const lawnEdge = base.topRadius * front, sandEdge = LAND * 0.83 * front;
    g.add(box(2.8, 0.12, lawnEdge - 10, C.path, { y: top + 0.03, z: (lawnEdge + 10) / 2 }));
    const run = (sandEdge - lawnEdge) / 3;
    for (let i = 0; i < 4; i++) {
        const y = top + 0.1 - i * 0.33;
        g.add(box(3.4, 1.4, run + 0.02 * i, i % 2 ? C.sandstoneDark : C.sandstone, { y: y - 0.7, z: lawnEdge + run * i }));
    }
    g.add(flowerBed({ y: top + 0.1, z: ovalZ }));
    for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
            g.add(palm(r.range(4.6, 5.3), { x: s * 2.9, y: top - 0.05, z: 11.4 + i * 2.5, ry: s > 0 ? r.range(-0.6, 0.6) : Math.PI + r.range(-0.6, 0.6) }));
        }
        g.add(palm(5.6, { x: s * 6.2, y: top - 0.05, z: 9.2, ry: s > 0 ? 0.3 : 2.8 }));
    }

    // oaks and shrubs around the back and sides
    for (const [x, z, h] of [[-6, -13, 4.4], [-10.5, -10.5, 3.8], [5, -13.4, 4], [9.5, -11.2, 4.6], [0.5, -14.2, 3.6], [-9.5, 11, 3.2], [10, 10.8, 3.5]]) {
        g.add(roundTree(h, { x, y: top - 0.05, z, ry: r() * 6 }));
    }
    for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) g.add(ball(r.range(0.4, 0.6), i % 2 ? C.leaf : C.leafDark, { x: s * (3 + i * 0.75), y: top + 0.3, z: 1.5, s: [1, 0.8, 1], ry: r() * 3 }, 0));
    }

    bake(g);

    // ---- moving parts ----
    const birds = [];
    for (let i = 0; i < 3; i++) {
        const b = makeBird();
        g.add(b.bird);
        birds.push(b);
    }

    function update(dt, t) {
        for (let i = 0; i < birds.length; i++) {
            const { bird, left, right } = birds[i];
            const a = t * 0.35 + i * 0.62 + (i === 2 ? 2.4 : 0);
            const radius = 6 + i * 0.9;
            bird.position.set(Math.cos(a) * radius, top + 16.5 + i * 0.8 + Math.sin(t * 0.7 + i * 2) * 0.4, TOWER_Z + Math.sin(a) * radius);
            bird.rotation.y = -a;
            const flap = 0.15 + Math.sin(t * 5 + i * 1.7) * 0.4;
            left.rotation.z = flap;
            right.rotation.z = -flap;
        }
    }
    update(0, 0);

    return { group: g, radius: RADIUS, update };
}
