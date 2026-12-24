// Shared building kit for everything in the game world.
//
// The look is deliberately simple: low-poly shapes, flat shading, matte colours.
// Every model is built from the helpers here so the islands, the whale and the
// ship all read as parts of the same little world.

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Palette. The sea blues and the accents are the website's own CSS colours.
// ---------------------------------------------------------------------------
export const C = {
    // sea (from styles.css)
    seaDeep: 0x0a3d62,
    seaPrimary: 0x1e6091,
    seaLight: 0x3a86a8,
    seaFoam: 0x6fb3d2,
    seaSky: 0xa8d5e5,
    foam: 0xeaf6fb,

    // accents (from styles.css)
    coral: 0xe07a5f,
    coralDark: 0xc4604a,
    gold: 0xd4a853,
    parchment: 0xf5ecd9,
    sepia: 0xa58a5c,

    // land
    sand: 0xead9a8,
    sandDark: 0xd6c08a,
    grass: 0x8dba6e,
    grassDark: 0x6f9f58,
    rock: 0x949fa8,
    rockDark: 0x717d88,
    snow: 0xf6f9fb,
    snowShade: 0xdce7ef,
    path: 0xd9c9a8,

    // plants
    pine: 0x40795a,
    pineDark: 0x2f6048,
    leaf: 0x69a35c,
    leafDark: 0x4f8a4c,
    palm: 0x5c9a55,
    trunk: 0x7b5b3e,

    // buildings
    wood: 0x8b6743,
    woodDark: 0x5b4431,
    sandstone: 0xdfbe8f,
    sandstoneDark: 0xc7a273,
    roofRed: 0xc45a40,
    brick: 0xdcc594,
    brickDark: 0xc2a877,
    slate: 0x5a6a78,
    goldLeaf: 0xe6bd3c,
    white: 0xfaf8f2,
    black: 0x2b3038,
    glass: 0x7fb5cc,

    // characters
    whale: 0xf4f2ea,
    whaleShade: 0xdad7cc,
    sail: 0xf2ead8,
};

// ---------------------------------------------------------------------------
// Materials: one cached matte, flat-shaded material per colour.
// ---------------------------------------------------------------------------
const materials = new Map();

export function mat(color, opts = {}) {
    const key = `${color}|${JSON.stringify(opts)}`;
    let m = materials.get(key);
    if (!m) {
        m = new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });
        materials.set(key, m);
    }
    return m;
}

// ---------------------------------------------------------------------------
// Placement + primitives
// ---------------------------------------------------------------------------

// place(obj, { x, y, z, rx, ry, rz, s }) - s is a number or [sx, sy, sz].
export function place(obj, o = {}) {
    obj.position.set(o.x ?? 0, o.y ?? 0, o.z ?? 0);
    obj.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    if (o.s !== undefined) {
        if (Array.isArray(o.s)) obj.scale.set(o.s[0], o.s[1], o.s[2]);
        else obj.scale.setScalar(o.s);
    }
    return obj;
}

// mesh(geometry, colorOrMaterial, placement)
export function mesh(geometry, color, o = {}) {
    const material = color && color.isMaterial ? color : mat(color);
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = o.receive ?? true;
    return place(m, o);
}

export function group(o = {}, ...children) {
    const g = new THREE.Group();
    for (const child of children) g.add(child);
    return place(g, o);
}

// All primitives are centred on their own origin, like the three.js geometries.
export const box = (w, h, d, color, o) => mesh(new THREE.BoxGeometry(w, h, d), color, o);

export const cyl = (rTop, rBottom, h, color, o, sides = 8) =>
    mesh(new THREE.CylinderGeometry(rTop, rBottom, h, sides), color, o);

export const cone = (r, h, color, o, sides = 6) =>
    mesh(new THREE.ConeGeometry(r, h, sides), color, o);

// detail 0 = chunky 20-face blob, 1 = rounder, 2 = round.
export const ball = (r, color, o, detail = 1) =>
    mesh(new THREE.IcosahedronGeometry(r, detail), color, o);

// ---------------------------------------------------------------------------
// Randomness (deterministic, so the world looks the same on every visit)
// ---------------------------------------------------------------------------
export function rng(seed = 1) {
    let a = seed >>> 0;
    const r = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    r.range = (lo, hi) => lo + (hi - lo) * r();
    r.pick = (list) => list[Math.floor(r() * list.length)];
    return r;
}

// Nudge every vertex of a geometry by up to +-amount (number or [ax, ay, az]).
// Coincident vertices move together, so the surface never cracks open.
export function jitter(geometry, amount, rand = Math.random) {
    const [ax, ay, az] = Array.isArray(amount) ? amount : [amount, amount, amount];
    const pos = geometry.attributes.position;
    const seen = new Map();
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const key = `${Math.round(x * 1e3)},${Math.round(y * 1e3)},${Math.round(z * 1e3)}`;
        let d = seen.get(key);
        if (!d) {
            d = [(rand() * 2 - 1) * ax, (rand() * 2 - 1) * ay, (rand() * 2 - 1) * az];
            seen.set(key, d);
        }
        pos.setXYZ(i, x + d[0], y + d[1], z + d[2]);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    return geometry;
}

// ---------------------------------------------------------------------------
// Island base: a sandy skirt that dips under the water plus a grassy plateau.
// ---------------------------------------------------------------------------

// A smooth, seeded wobble of the coastline: multiply a radius by outline(theta).
export function coastline(seed = 1, amount = 0.08) {
    const r = rng(seed);
    const terms = [2, 3, 5].map((k) => ({ k, a: amount * r.range(0.4, 1) / Math.sqrt(k - 1), p: r.range(0, Math.PI * 2) }));
    return (theta) => 1 + terms.reduce((sum, t) => sum + t.a * Math.sin(t.k * theta + t.p), 0);
}

// A squat tapered disc whose outline follows `outline`.
export function lumpyDisc(rTop, rBottom, yTop, yBottom, color, outline = () => 1, sides = 18) {
    const geometry = new THREE.CylinderGeometry(rTop, rBottom, yTop - yBottom, sides, 1);
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const f = outline(Math.atan2(z, x));
        pos.setX(i, x * f);
        pos.setZ(i, z * f);
    }
    geometry.computeVertexNormals();
    return mesh(geometry, color, { y: (yTop + yBottom) / 2 });
}

// islandBase({ radius, height, seed, sand, grass })
//   radius - roughly where the beach meets the water (use it as the collision radius)
//   height - y of the flat grassy top, where buildings stand (waves reach y = 0.9,
//            the sandy shelf sits at y = 1.1, so keep height >= 2)
// Returns { group, topY, topRadius, outline }.
export function islandBase({ radius = 24, height = 2.2, seed = 1, sand = C.sand, grass = C.grass, sides = 18 } = {}) {
    const outline = coastline(seed);
    const g = new THREE.Group();
    // beach: from well under the water up to a low sandy shelf
    g.add(lumpyDisc(radius * 0.92, radius * 1.32, 1.1, -5, sand, outline, sides));
    // plateau
    const topRadius = radius * 0.76;
    g.add(lumpyDisc(topRadius, radius * 0.83, height, 1.0, grass, outline, sides));
    return { group: g, topY: height, topRadius, outline };
}

// ---------------------------------------------------------------------------
// Trees
// ---------------------------------------------------------------------------
export function pine(h = 5, o = {}) {
    const g = new THREE.Group();
    g.add(cyl(h * 0.05, h * 0.07, h * 0.3, C.trunk, { y: h * 0.15 }, 5));
    g.add(cone(h * 0.3, h * 0.45, C.pineDark, { y: h * 0.42 }, 6));
    g.add(cone(h * 0.23, h * 0.4, C.pine, { y: h * 0.64, ry: 0.5 }, 6));
    g.add(cone(h * 0.15, h * 0.32, C.pine, { y: h * 0.84, ry: 1 }, 6));
    return place(g, o);
}

export function roundTree(h = 4.5, o = {}) {
    const g = new THREE.Group();
    g.add(cyl(h * 0.06, h * 0.08, h * 0.5, C.trunk, { y: h * 0.25 }, 5));
    g.add(ball(h * 0.34, C.leaf, { y: h * 0.68, s: [1, 0.9, 1] }, 0));
    g.add(ball(h * 0.22, C.leafDark, { x: h * 0.2, y: h * 0.52, z: h * 0.1 }, 0));
    return place(g, o);
}

export function palm(h = 7, o = {}) {
    const g = new THREE.Group();
    // a trunk with a gentle lean, in three stubby segments
    const seg = h / 3;
    let x = 0;
    for (let i = 0; i < 3; i++) {
        g.add(cyl(h * 0.035, h * 0.045, seg * 1.05, C.trunk, { x, y: seg * (i + 0.5), rz: -0.08 * (i + 1) }, 5));
        x += seg * Math.sin(0.08 * (i + 1));
    }
    // drooping fronds
    for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const frond = box(h * 0.42, h * 0.02, h * 0.11, i % 2 ? C.palm : C.leafDark, { x: h * 0.19, y: -h * 0.04, rz: -0.45 });
        g.add(group({ x, y: h, ry: a }, frond));
    }
    g.add(ball(h * 0.05, C.woodDark, { x, y: h - h * 0.02 }, 0));
    return place(g, o);
}

// ---------------------------------------------------------------------------
// bake(root): merge every static matte mesh under `root` into ONE mesh with
// vertex colours, so a whole island costs a single draw call.
//
// Anything that animates must be left out: set `userData.keep = true` on it (or
// on any of its ancestors below root) before calling bake(). Transparent or
// otherwise special materials are skipped automatically.
// ---------------------------------------------------------------------------
export function bake(root) {
    root.updateMatrixWorld(true);
    const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const positions = [], normals = [], colors = [];
    const baked = [];
    const m4 = new THREE.Matrix4();
    const n3 = new THREE.Matrix3();
    const v = new THREE.Vector3();

    const bakeable = (obj) =>
        obj.isMesh && !obj.isInstancedMesh && !obj.isSkinnedMesh && obj.visible &&
        obj.material && !Array.isArray(obj.material) && obj.material.isMeshLambertMaterial &&
        !obj.material.transparent && !obj.material.vertexColors && !obj.material.map &&
        obj.material.emissive.getHex() === 0;

    const visit = (obj, keep) => {
        keep = keep || obj.userData.keep === true;
        if (!keep && bakeable(obj)) {
            const geometry = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry;
            m4.multiplyMatrices(rootInverse, obj.matrixWorld);
            n3.getNormalMatrix(m4);
            const flip = m4.determinant() < 0; // mirrored parts need their winding reversed
            const p = geometry.attributes.position, n = geometry.attributes.normal;
            const c = obj.material.color;
            for (let tri = 0; tri < p.count; tri += 3) {
                for (let k = 0; k < 3; k++) {
                    const i = tri + (flip ? 2 - k : k);
                    v.fromBufferAttribute(p, i).applyMatrix4(m4);
                    positions.push(v.x, v.y, v.z);
                    if (n) v.fromBufferAttribute(n, i).applyMatrix3(n3).normalize();
                    else v.set(0, 1, 0);
                    normals.push(v.x, v.y, v.z);
                    colors.push(c.r, c.g, c.b);
                }
            }
            baked.push(obj);
        }
        for (const child of obj.children) visit(child, keep);
    };
    visit(root, false);
    if (!baked.length) return null;

    for (const obj of baked) {
        if (obj === root) continue;
        if (obj.children.length) {
            // keep the (un-baked) children in place under a plain group
            const stand = new THREE.Group();
            stand.position.copy(obj.position);
            stand.quaternion.copy(obj.quaternion);
            stand.scale.copy(obj.scale);
            while (obj.children.length) stand.add(obj.children[0]);
            obj.parent.add(stand);
        }
        obj.parent.remove(obj);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const merged = new THREE.Mesh(geometry, mat(0xffffff, { vertexColors: true }));
    merged.castShadow = true;
    merged.receiveShadow = true;
    merged.name = 'baked';
    root.add(merged);
    return merged;
}
