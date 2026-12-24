// Stanford: Hoover Tower with Tanner Fountain in front of it, a corner of the
// Main Quad, and the Oval with its red S on the seaward side.

import * as THREE from 'three';
import { C, mat, mesh, group, box, cyl, cone, ball, rng, islandBase, palm, roundTree, bake } from '../lib/kit.js';

const RADIUS = 29;            // collision radius
const LAND = 28.2;            // a touch smaller, so the wobbly beach stays inside it
const CAMPUS = { x: -5.5, z: -3 };  // the tower's axis sits left of centre, to leave room for the Oval
const OVAL = { x: 11.6, z: 10.6 };
const TOWER_Z = -4;           // within the campus

// Colours only this island needs.
const GRASS = 0xa9b768;      // dry California gold-green
const LAWN = 0x86ae5e;
const WINDOW = 0x6b5a4c;     // warm dark behind the window strips
const ROOF_DARK = 0xa84a34;
const PAVING = 0xeadfc6;     // pale stone of the fountain plaza
const WATER = 0x58a9cb;
const CARDINAL = 0xc02a33;
const SPRAY = 0xd3ebf4;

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
// Tanner Fountain: a wide, low stone basin on a round plaza. A ring of jets
// arcs in to a plume in the middle. Everything stands on y = 0.
// ---------------------------------------------------------------------------
const PLAZA_R = 5.7;
const BASIN_R = 3.9;          // inside of the stone rim
const WATER_Y = 0.5;
const JETS = 14;
const JET_FROM = 3.45, JET_TO = 0.75, JET_H = 1.9;
const DROPS = 3;              // drops in flight on each jet

// Height above the water of a jet, p = 0 at its nozzle and 1 where it lands.
const jetHeight = (p) => 4 * JET_H * p * (1 - p);

function fountainStone(o) {
    const g = group(o);
    g.add(cyl(PLAZA_R, PLAZA_R, 0.2, C.sandstoneDark, { y: 0.06 }, 24));
    g.add(cyl(PLAZA_R - 0.4, PLAZA_R - 0.4, 0.2, PAVING, { y: 0.1 }, 24));
    const rim = [[BASIN_R + 0.75, 0.1], [BASIN_R + 0.6, 0.85], [BASIN_R, 0.85], [BASIN_R, 0.2]];
    g.add(mesh(new THREE.LatheGeometry(rim.map((p) => new THREE.Vector2(...p)), 24), C.sandstone));
    g.add(cyl(BASIN_R + 0.05, BASIN_R + 0.05, 0.3, WATER, { y: WATER_Y - 0.15 }, 24));
    return g;
}

// The arcs of water, all in one mesh standing on the water surface.
function makeJets() {
    const jets = new THREE.Group();
    const points = [];
    for (let i = 0; i <= 7; i++) points.push(new THREE.Vector3(JET_FROM + (JET_TO - JET_FROM) * i / 7, jetHeight(i / 7), 0));
    const arc = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 7, 0.11, 4);
    for (let i = 0; i < JETS; i++) jets.add(mesh(arc, SPRAY, { ry: (i + 0.5) / JETS * Math.PI * 2 }));
    const merged = bake(jets);
    merged.castShadow = false;
    merged.userData.keep = true;
    return merged;
}

// The parts that move: jets, plume, drops riding the jets, ripples on the water.
function makeSpray(o) {
    const g = group(o);
    g.userData.keep = true;
    const jets = makeJets();
    // four blobs of foam, stacked and narrowing upwards: [radius, y, stretch]
    const plume = group({}, ...[[1.05, 0.2, 0.7], [0.78, 1, 1.2], [0.58, 2, 1.3], [0.36, 2.9, 1.4]].map(([r, y, sy]) => ball(r, C.foam, { y, s: [1, sy, 1], ry: y }, 1)));
    const drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.21, 0), mat(C.white), JETS * DROPS);
    const ripples = [0, 1].map(() => mesh(new THREE.RingGeometry(0.9, 1, 24).rotateX(-Math.PI / 2), C.seaSky, { y: 0.03, cast: false }));
    bake(plume);
    g.add(jets, plume, drops, ...ripples);

    const m = new THREE.Matrix4();
    function update(t) {
        jets.scale.y = 1 + Math.sin(t * 2.1) * 0.1;
        plume.scale.y = 1 + Math.sin(t * 2.1 + 0.9) * 0.16 + Math.sin(t * 5.3) * 0.05;
        for (let i = 0; i < JETS; i++) {
            const a = (i + 0.5) / JETS * Math.PI * 2;
            for (let k = 0; k < DROPS; k++) {
                const p = (t * 0.7 + k / DROPS + i * 0.09) % 1;
                const r = JET_FROM + (JET_TO - JET_FROM) * p;
                const size = Math.min(1, p * 6, (1 - p) * 6); // grows at the nozzle, melts into the plume
                m.makeScale(size, size, size);
                m.setPosition(Math.cos(a) * r, jetHeight(p) * jets.scale.y, -Math.sin(a) * r);
                drops.setMatrixAt(i * DROPS + k, m);
            }
        }
        drops.instanceMatrix.needsUpdate = true;
        // each ripple starts under the plume and ends inside the stone rim
        for (let i = 0; i < ripples.length; i++) {
            const r = 0.6 + (BASIN_R - 0.2) * ((t * 0.3 + i / ripples.length) % 1);
            ripples[i].scale.set(r, 1, r);
        }
    }
    return { group: g, update };
}

// ---------------------------------------------------------------------------
// The Oval: a red block S planted on a long green lawn, with a path around it.
// It is longer in z than it is wide, because the camera squashes that direction.
// ---------------------------------------------------------------------------
function oval(o) {
    const g = group(o);
    const r = rng(11);
    g.add(cyl(1, 1, 0.16, C.path, { y: 0.06, s: [5.7, 1, 6.9] }, 28));
    g.add(cyl(1, 1, 0.3, C.sandstoneDark, { y: 0.1, s: [4.85, 1, 6.05] }, 28));
    g.add(cyl(1, 1, 0.3, LAWN, { y: 0.15, s: [4.6, 1, 5.8] }, 28));
    const rows = ['.#####.', '##...##', '##.....', '.#####.', '.....##', '##...##', '.#####.'];
    const dx = 0.93, dz = 1.38;
    rows.forEach((row, j) => [...row].forEach((cell, i) => {
        if (cell !== '#') return;
        const x = (i - 3) * dx, z = (j - 3) * dz;
        g.add(box(dx, 0.3, dz, CARDINAL, { x, y: 0.35, z }));
        g.add(ball(r.range(0.5, 0.6), CARDINAL, { x, y: 0.5, z, s: [1, 0.6, 1.35] }, 0));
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

    // everything on the tower's axis is laid out around the campus origin
    const campus = group(CAMPUS);
    g.add(campus);

    const tower = hooverTower();
    tower.position.set(0, top, TOWER_Z);
    campus.add(tower);

    // the quad: wings either side of the tower, turning forwards round a court
    const qx = 12.6, qz = TOWER_Z - 0.6;
    for (const s of [-1, 1]) {
        campus.add(arcade(6.9, 4, { x: s * 7.5, y: top, z: qz }));
        campus.add(pavilion(3.5, 3.3, { x: s * qx, y: top, z: qz }));
        campus.add(arcade(6.8, 4, { x: s * qx, y: top, z: qz + 5.1, ry: -s * Math.PI / 2 }));
        campus.add(pavilion(3.1, 3.0, { x: s * qx, y: top, z: qz + 9.9 }));
        // paved court with a round planted bed
        campus.add(box(6.4, 0.12, 7.6, C.path, { x: s * 7.9, y: top + 0.04, z: qz + 5.4 }));
        campus.add(cyl(1.6, 1.7, 0.35, C.sandstoneDark, { x: s * 8, y: top + 0.2, z: qz + 5.4 }, 12));
        campus.add(cyl(1.35, 1.35, 0.2, LAWN, { x: s * 8, y: top + 0.36, z: qz + 5.4 }, 12));
        campus.add(roundTree(3.4, { x: s * 8, y: top + 0.4, z: qz + 5.4, ry: r() * 6 }));
    }

    // the fountain plaza, joined to the tower steps and to the steps down to the beach
    const plazaZ = 8;
    campus.add(box(4.4, 0.12, 2.4, C.path, { y: top + 0.05, z: 2.4 }));
    campus.add(fountainStone({ y: top, z: plazaZ }));
    // the drive runs on to the edge of the plateau, then steps go down to the beach
    const edge = (radius) => {
        let z = radius;
        for (let i = 0; i < 8; i++) z = Math.sqrt((radius * base.outline(Math.atan2(z, CAMPUS.x))) ** 2 - CAMPUS.x ** 2);
        return z - CAMPUS.z;
    };
    const lawnEdge = edge(base.topRadius) + 0.4, sandEdge = edge(LAND * 0.83);
    campus.add(box(2.8, 0.12, lawnEdge - 13, C.path, { y: top + 0.03, z: (lawnEdge + 13) / 2 }));
    const run = (sandEdge - lawnEdge) / 3;
    for (let i = 0; i < 4; i++) {
        const y = top + 0.1 - i * 0.33;
        campus.add(box(3.4, 1.4, run + 0.02 * i, i % 2 ? C.sandstoneDark : C.sandstone, { y: y - 0.7, z: lawnEdge + run * i }));
    }
    // palms curve round the plaza, leaving the view of the water open
    for (const s of [-1, 1]) {
        for (const [x, z, h] of [[7.4, 8.4, 5.4], [7.1, 12.2, 5], [5.2, 15.2, 4.5]]) {
            campus.add(palm(h, { x: s * x, y: top - 0.05, z, ry: s > 0 ? r.range(-0.6, 0.6) : Math.PI + r.range(-0.6, 0.6) }));
        }
    }

    // the Oval, with a path across from the plaza
    g.add(oval({ x: OVAL.x, y: top, z: OVAL.z }));
    const link = { x: 3.4, z: 7.2 };
    g.add(box(8, 0.12, 2, C.path, { x: link.x, y: top + 0.02, z: link.z, ry: -0.36 }));

    // oaks and shrubs around the back and sides
    for (const [x, z, h] of [
        [-11.5, -16, 4.4], [-16, -13.5, 3.8], [-0.5, -16.4, 4], [4, -14.2, 4.6], [-5, -17.2, 3.6], [-17.1, 6.8, 3.2],
        [9.5, -13.5, 4.4], [13.8, -9.8, 4.8], [13, -4, 4], [17.4, -4.6, 4.3], [18.6, 1, 3.6], [3.6, 16.6, 3.4],
    ]) {
        g.add(roundTree(h, { x, y: top - 0.05, z, ry: r() * 6 }));
    }
    for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) campus.add(ball(r.range(0.4, 0.6), i % 2 ? C.leaf : C.leafDark, { x: s * (3 + i * 0.75), y: top + 0.3, z: 1.5, s: [1, 0.8, 1], ry: r() * 3 }, 0));
    }

    bake(g);

    // ---- moving parts ----
    const spray = makeSpray({ y: top + WATER_Y, z: plazaZ });
    campus.add(spray.group);
    const birds = [];
    for (let i = 0; i < 3; i++) {
        const b = makeBird();
        campus.add(b.bird);
        birds.push(b);
    }

    function update(dt, t) {
        spray.update(t);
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
