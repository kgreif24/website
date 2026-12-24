// The white whale: the player's character.
//
//     const whale = createWhale();
//     whale.update(dt, t, { speed, turn, powered });
//         speed    0 resting, 1 cruising, ~1.6 charging
//         turn     -1..1, positive = the nose is swinging toward local +X
//         powered  true once he has eaten enough squid to sink the ship
//     whale.spout();   whale.chomp();
//
// The whole animal is one skinned mesh over a short chain of bones, so he bends
// smoothly along the spine and costs a single draw call:
//
//     root -> head -> jaw
//        |       \-> rage (brows and blush, tucked inside the head until powered)
//        |-> flippers
//        \-> spine1 -> spine2 -> spine3 -> fluke

import * as THREE from 'three';
import { C, mat, mesh, box, cyl, cone, ball, group, jitter, rng, bake } from '../lib/kit.js';

const LENGTH = 10;

// ---------------------------------------------------------------------------
// Rigging helper (also used by squid.js)
// ---------------------------------------------------------------------------

// riggedMesh(root, bones, parts, material): bake each part and merge them into
// one SkinnedMesh. A part is [object, weight]; weight is either a bone index, or
// a function (x, y, z, out) that fills out = [boneA, boneB, shareOfB].
// The bones must already be parented under `root` in their rest pose.
export function riggedMesh(root, bones, parts, material) {
    const positions = [], normals = [], colors = [], skinIndex = [], skinWeight = [];
    const out = [0, 0, 0];
    for (const [object, weight] of parts) {
        const { position, normal, color } = bake(group({}, object)).geometry.attributes;
        for (let i = 0; i < position.count; i++) {
            const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
            positions.push(x, y, z);
            normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
            colors.push(color.getX(i), color.getY(i), color.getZ(i));
            if (typeof weight === 'function') weight(x, y, z, out);
            else { out[0] = weight; out[1] = 0; out[2] = 0; }
            skinIndex.push(out[0], out[1], 0, 0);
            skinWeight.push(1 - out[2], out[2], 0, 0);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));

    const skin = new THREE.SkinnedMesh(geometry, material);
    skin.castShadow = true;
    skin.receiveShadow = true;
    skin.frustumCulled = false; // the rest-pose bounds do not follow the bones
    root.add(skin);
    root.updateMatrixWorld(true);
    skin.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
    return skin;
}

// A tube along z. Each ring is [z, halfWidth, top, bottom, squareness]; squareness 2
// is an ellipse, larger is boxier. Faces whose middle is lower than `split` of the
// way up take the second colour.
export function loft(rings, sides, color, underColor = color, split = 0.3, wobble = 0, seed = 1) {
    const point = ([z, w, top, bottom, n], i) => {
        const a = ((i + 0.5) / sides) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a), e = 2 / n;
        return [
            w * Math.sign(c) * Math.abs(c) ** e,
            (top + bottom) / 2 + ((top - bottom) / 2) * Math.sign(s) * Math.abs(s) ** e,
            z,
        ];
    };
    const over = [], under = [];
    for (let r = 0; r + 1 < rings.length; r++) {
        for (let i = 0; i < sides; i++) {
            const a = point(rings[r], i), b = point(rings[r], i + 1);
            const c = point(rings[r + 1], i), d = point(rings[r + 1], i + 1);
            const height = (Math.sin(((i + 1) / sides) * Math.PI * 2) + 1) / 2;
            const list = height < split ? under : over;
            if (rings[r + 1][0] > rings[r][0]) list.push(...a, ...b, ...c, ...b, ...d, ...c);
            else list.push(...a, ...c, ...b, ...b, ...c, ...d);
        }
    }
    // end caps
    for (const [ring, front] of [[rings[0], rings[0][0] > rings[1][0]], [rings.at(-1), rings.at(-1)[0] > rings[0][0]]]) {
        const mid = [0, (ring[2] + ring[3]) / 2, ring[0]];
        for (let i = 0; i < sides; i++) {
            const a = point(ring, i), b = point(ring, i + 1);
            over.push(...mid, ...(front ? a : b), ...(front ? b : a));
        }
    }
    const g = new THREE.Group();
    for (const [list, tint] of [[over, color], [under, underColor]]) {
        if (!list.length) continue;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
        geometry.computeVertexNormals();
        g.add(mesh(geometry, tint));
    }
    if (wobble) {
        // one shared generator would jitter the shared edge differently in the two
        // halves, so derive the nudge from the position itself
        for (const m of g.children) {
            const pos = m.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
                const h = Math.sin(x * 12.9 + y * 78.2 + z * 37.7 + seed) * 43.7;
                pos.setXYZ(i, x + wobble * Math.sin(h), y + wobble * Math.sin(h * 1.7), z + wobble * Math.sin(h * 2.3));
            }
        }
    }
    return g;
}

// A flat paddle: an outline [x, z] in plan, `thick` deep at the root (x = 0) and
// thinner towards the tip, curling upwards by `curl`.
function paddle(outline, thick, color, curl = 0) {
    const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2).translate(0, -0.5, 0);
    const span = Math.max(...outline.map(([x]) => Math.abs(x)));
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const k = Math.abs(pos.getX(i)) / span;
        pos.setY(i, pos.getY(i) * thick * (1 - 0.65 * k) + curl * k * k);
    }
    geometry.computeVertexNormals();
    return mesh(geometry, color);
}

// ---------------------------------------------------------------------------
// Skeleton layout
// ---------------------------------------------------------------------------
const ROOT = 0, HEAD = 1, JAW = 2, RAGE = 3, SPINE1 = 4, SPINE2 = 5, SPINE3 = 6, FLUKE = 7, FLIP_L = 8, FLIP_R = 9;

// Rest position of every bone, in model space, and its parent.
const BONES = [
    [0, 0, 0, -1],            // ROOT
    [0, 0, 1.3, ROOT],        // HEAD
    [0, -0.85, 1.5, HEAD],    // JAW
    [0, 0.2, 3.0, HEAD],      // RAGE
    [0, 0.1, -0.6, ROOT],     // SPINE1
    [0, 0.3, -2.0, SPINE1],   // SPINE2
    [0, 0.45, -3.1, SPINE2],  // SPINE3
    [0, 0.5, -3.95, SPINE3],  // FLUKE
    [1.25, -0.35, 1.0, ROOT], // FLIP_L (his left is +X)
    [-1.25, -0.35, 1.0, ROOT], // FLIP_R
];

// Along the spine each joint blends over +-width, so the skin bends like rubber.
// [z of the joint, half-width, bone in front, bone behind]
const JOINTS = [
    [1.3, 0.65, HEAD, ROOT],
    [-0.6, 0.75, ROOT, SPINE1],
    [-2.0, 0.6, SPINE1, SPINE2],
    [-3.1, 0.45, SPINE2, SPINE3],
    [-3.95, 0.35, SPINE3, FLUKE],
];
function spineWeight(x, y, z, out) {
    out[0] = HEAD; out[1] = HEAD; out[2] = 0;
    for (const [at, width, front, behind] of JOINTS) {
        if (z > at + width) return;
        const k = Math.min(1, (at + width - z) / (2 * width));
        out[0] = front; out[1] = behind; out[2] = k * k * (3 - 2 * k);
    }
}

// Tail to nose: [z, halfWidth, top, bottom, squareness]
const BODY = [
    [-4.25, 0.24, 0.66, 0.36, 2],
    [-3.75, 0.3, 0.76, 0.2, 2],
    [-3.1, 0.46, 0.9, -0.1, 2],
    [-2.5, 0.68, 1.06, -0.45, 2],
    [-1.8, 0.96, 1.24, -0.85, 2.1],
    [-1.0, 1.24, 1.42, -1.2, 2.2],
    [-0.1, 1.46, 1.52, -1.45, 2.3],
    [0.8, 1.54, 1.5, -1.5, 2.4],
    [1.5, 1.5, 1.5, -1.35, 2.6],
    [2.1, 1.52, 1.66, -1.05, 3.0],
    [3.2, 1.5, 1.76, -0.95, 3.3],
    [4.3, 1.38, 1.72, -0.85, 3.4],
    [4.85, 1.18, 1.52, -0.65, 3.2],
    [5.0, 0.82, 1.14, -0.3, 2.8],
];

const BLOWHOLE = [0.42, 1.75, 4.25];

function buildParts() {
    const { whale, whaleShade } = C;
    const parts = [];
    const add = (weight, ...objects) => { for (const o of objects) parts.push([o, weight]); };

    // body, hump and the knuckles that run down to the tail
    add(spineWeight, loft(BODY, 12, whale, whaleShade, 0.36, 0.035, 3));
    const knuckle = (z, y, r) => ball(r, whale, { y, z, s: [0.62, 0.62, 1.15] }, 1);
    add(SPINE1, knuckle(-1.45, 1.22, 0.62));
    add(spineWeight, knuckle(-2.2, 1.08, 0.3), knuckle(-2.72, 0.95, 0.25), knuckle(-3.18, 0.84, 0.2));

    // flukes
    const half = [[0, -3.75], [0.3, -3.8], [1.2, -4.05], [2.05, -4.5], [2.55, -5.1], [1.75, -4.98], [0.95, -5.0], [0.3, -4.85], [0, -4.6]];
    const fluke = group({ y: 0.5 },
        paddle(half, 0.34, whale, 0.16),
        paddle(half.map(([x, z]) => [-x, z]), 0.34, whale, 0.16));
    add(FLUKE, fluke);

    // flippers
    const fin = [[-0.2, 0.42], [0.55, 0.42], [1.3, 0.0], [1.6, -0.55], [1.2, -0.78], [0.5, -0.5], [-0.2, -0.4]];
    add(FLIP_L, group({ x: 1.25, y: -0.35, z: 1.0, rz: -0.12 }, paddle(fin, 0.3, whale)));
    add(FLIP_R, group({ x: -1.25, y: -0.35, z: 1.0, rz: 0.12 }, paddle(fin.map(([x, z]) => [-x, z]), 0.3, whale)));

    // lower jaw, with a pink mouth and a few peg teeth
    const jaw = group({},
        loft([[1.3, 0.5, -0.95, -1.4, 2.4], [2.4, 0.42, -1.02, -1.4, 2.4], [3.6, 0.32, -0.98, -1.3, 2.4], [4.2, 0.2, -0.95, -1.18, 2.2]], 6, whaleShade),
        box(0.5, 0.08, 2.3, C.coral, { y: -0.97, z: 2.8 }));
    for (let i = 0; i < 4; i++) {
        for (const side of [-1, 1]) {
            jaw.add(cone(0.07, 0.22, C.white, { x: side * (0.34 - i * 0.04), y: -0.88, z: 2.2 + i * 0.5 }, 4));
        }
    }
    add(JAW, jaw);
    add(HEAD, box(0.9, 0.08, 2.4, C.coralDark, { y: -0.93, z: 2.9 }));

    // face: eyes, a mouth line, the blowhole and some old scars
    for (const side of [-1, 1]) {
        add(HEAD,
            ball(0.3, whaleShade, { x: side * 1.38, y: 0.5, z: 1.95, s: [0.7, 0.9, 1.2] }),
            ball(0.21, C.black, { x: side * 1.5, y: 0.5, z: 1.98 }),
            ball(0.065, C.white, { x: side * 1.66, y: 0.62, z: 2.02 }, 0));
    }
    const mark = (x, z, len, ry, y = 1.75) => box(0.07, 0.05, len, whaleShade, { x, y, z, ry });
    add(HEAD,
        box(0.13, 0.08, 0.42, C.slate, { x: BLOWHOLE[0], y: BLOWHOLE[1] - 0.03, z: BLOWHOLE[2], ry: 0.35 }),
        mark(-0.55, 3.5, 0.9, 0.5), mark(-0.3, 3.35, 0.7, 0.55), mark(-0.6, 2.7, 0.5, -0.5));

    // two old harpoons, one of them bent, with a scrap of rope still on it
    const harpoon = (o, bend) => group(o,
        cyl(0.045, 0.045, 0.7, C.slate, { y: 0.2 }, 5),
        cyl(0.075, 0.075, 1.0, C.wood, { y: 0.95 }, 5),
        group({ y: 1.42, rz: bend }, cyl(0.065, 0.075, 0.75, C.wood, { y: 0.34 }, 5)));
    const roped = harpoon({ x: -0.55, y: 1.3, z: 0.3, rx: -0.6, rz: 0.4 }, 0.45);
    for (const y of [0.52, 0.62, 0.72]) roped.add(cyl(0.12, 0.12, 0.08, C.sandstoneDark, { y, rz: 0.12 }, 6));
    const rope = (x, y, z, len, o) => cyl(0.045, 0.045, len, C.sandstoneDark, { x, y, z, ...o }, 4);
    add(ROOT, roped,
        harpoon({ x: 0.5, y: 1.25, z: -0.35, rx: -0.85, rz: -0.3 }, -0.12),
        rope(-0.86, 1.52, -0.18, 0.7, { rx: 1.2, rz: 0.3 }),
        rope(-1.1, 1.24, -0.62, 0.55, { rx: 0.9, rz: -0.7 }));

    // powered: a dark frown and a coral flush on the cheeks
    for (const side of [-1, 1]) {
        add(RAGE,
            cyl(0.07, 0.17, 1.15, C.slate, { x: side * 0.85, y: 1.7, z: 2.6, ry: side * 0.6, rz: -side * (Math.PI / 2 + 0.1), s: [0.75, 1, 1] }, 6),
            ball(0.66, C.coral, { x: side * 1.25, y: 0.98, z: 3.05, rz: side * 0.3, s: [0.46, 0.78, 1.15] }, 2));
    }
    return parts;
}

// ---------------------------------------------------------------------------
// Foam and spray pools
// ---------------------------------------------------------------------------
const BOW = 18, CHURN = 12, RING = 18;
const DROPS = 14;
const GRAVITY = 10;
const SPOUT_TIME = 1.75;
const SPOUT_JET = 0.5; // how long the blowhole keeps blowing

export function createWhale() {
    const rand = rng(1851);
    const g = new THREE.Group();
    g.name = 'whale';

    // --- skeleton -------------------------------------------------------------
    const bones = BONES.map(() => new THREE.Bone());
    BONES.forEach(([x, y, z, parent], i) => {
        if (parent < 0) { g.add(bones[i]); bones[i].position.set(x, y, z); return; }
        const p = BONES[parent];
        bones[parent].add(bones[i]);
        bones[i].position.set(x - p[0], y - p[1], z - p[2]);
    });
    riggedMesh(g, bones, buildParts(), mat(0xffffff, { vertexColors: true }));
    const [root, head, jaw, rage, spine1, spine2, spine3, fluke, flipL, flipR] = bones;
    const headZ = head.position.z;

    // --- foam: flat chips lying on the water ------------------------------------
    const chip = new THREE.CircleGeometry(1, 7).rotateX(-Math.PI / 2);
    jitter(chip, [0.18, 0, 0.18], rand);
    const foam = new THREE.InstancedMesh(chip,
        new THREE.MeshBasicMaterial({ color: C.foam, transparent: true, opacity: 0.75, depthWrite: false }),
        BOW + CHURN + RING);
    foam.frustumCulled = false;
    foam.renderOrder = 2; // after the water
    foam.visible = false;
    g.add(foam);
    const chips = Array.from({ length: BOW + CHURN + RING }, () => ({
        size: rand.range(0.7, 1.25), dx: rand.range(-1, 1), dz: rand.range(-1, 1),
        spin: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand.range(0, 6.28)),
    }));

    // --- spray ------------------------------------------------------------------
    const spray = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
        new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8fa3ad, flatShading: true, transparent: true, opacity: 0.95, depthWrite: false }),
        DROPS);
    spray.frustumCulled = false;
    spray.renderOrder = 3;
    spray.visible = false;
    g.add(spray);
    const drops = Array.from({ length: DROPS }, (_, i) => {
        const side = i % 2 ? 1 : -1; // the two arms of the V
        const k = (i >> 1) / (DROPS / 2 - 1);
        return {
            delay: k * (SPOUT_JET - 0.05) + rand.range(0, 0.05),
            vx: 1.0 + side * rand.range(0.7, 1.25),
            vy: 8.2 - k * 1.6 + rand.range(-0.4, 0.4),
            vz: 1.5 + rand.range(-0.4, 0.5),
            size: rand.range(0.26, 0.42),
        };
    });

    // --- scratch + state ----------------------------------------------------------
    const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    let speed = 0, turn = 0, power = 0;   // eased copies of the state
    let beat = 0;                         // phase of the tail beat
    let drift = 0;                        // phase of the foam
    let spoutAge = Infinity, nextSpout = 3;
    let chompAge = Infinity;

    const setChip = (i, x, z, size) => {
        const c = chips[i];
        pos.set(x, 0.42 + (i % 5) * 0.012, z);
        scl.setScalar(Math.max(size, 0.0001) * c.size);
        foam.setMatrixAt(i, m4.compose(pos, c.spin, scl));
    };

    function updateFoam(dt) {
        const strength = Math.min(1.35, speed);
        foam.visible = strength > 0.03 || power > 0.03;
        if (!foam.visible) return;
        drift += dt * (0.35 + 0.55 * speed);
        // bow wave: chips peel off the forehead and slide back along both flanks
        for (let i = 0; i < BOW; i++) {
            const c = chips[i], side = i % 2 ? 1 : -1;
            const p = (drift + i / BOW) % 1;
            const x = side * (0.35 + 1.75 * Math.sqrt(p) + 1.0 * p + c.dx * 0.14) + turn * 0.5 * (1 - p);
            const z = 5.45 - 5.6 * p * p - 1.2 * p + c.dz * 0.15;
            setChip(i, x, z, strength * 0.5 * Math.min(1, p * 7 + 0.35) * (1 - p));
        }
        // churn behind the flukes
        for (let i = 0; i < CHURN; i++) {
            const c = chips[BOW + i];
            const p = (drift * 0.9 + i / CHURN) % 1;
            setChip(BOW + i, c.dx * (0.7 + p) - turn * 0.8, -4.7 - 3.8 * p * Math.min(1.2, strength) + c.dz * 0.3,
                strength * 0.55 * Math.min(1, p * 6) * (1 - p));
        }
        // powered: the sea boils in a ring around him
        for (let i = 0; i < RING; i++) {
            const c = chips[BOW + CHURN + i];
            const a = ((i + c.dx * 0.25) / RING) * Math.PI * 2 + drift * 0.25;
            const pulse = 0.5 + 0.5 * Math.sin(drift * 7 + i * 2.4);
            setChip(BOW + CHURN + i, Math.cos(a) * (2.7 + 0.25 * pulse), Math.sin(a) * (5.7 + 0.25 * pulse),
                power * (0.28 + 0.24 * pulse));
        }
        foam.instanceMatrix.needsUpdate = true;
    }

    function updateSpray(dt) {
        nextSpout -= dt;
        if (nextSpout <= 0) spout();
        if (spoutAge > SPOUT_TIME) { spray.visible = false; return; }
        spoutAge += dt;
        const boost = 1 + 0.12 * power;
        for (let i = 0; i < DROPS; i++) {
            const d = drops[i];
            const a = Math.max(0, spoutAge - d.delay);
            const life = a / (SPOUT_TIME - SPOUT_JET);
            const size = a > 0 && life < 1 ? d.size * boost * Math.min(1, 0.4 + a * 5) * (1 - life * life * 0.75) : 0.0001;
            pos.set(
                BLOWHOLE[0] + d.vx * a,
                BLOWHOLE[1] + d.vy * boost * a - 0.5 * GRAVITY * a * a,
                BLOWHOLE[2] + d.vz * a);
            scl.setScalar(size);
            spray.setMatrixAt(i, m4.compose(pos, spray.quaternion, scl));
        }
        spray.material.opacity = 0.95 * Math.min(1, (SPOUT_TIME - spoutAge) / 0.6);
        spray.visible = spoutAge < SPOUT_TIME;
        spray.instanceMatrix.needsUpdate = true;
    }

    function spout() {
        spoutAge = 0;
        nextSpout = power > 0.5 ? rand.range(2.4, 3.6) : rand.range(6, 10);
    }

    function chomp() { chompAge = 0; }

    function update(dt, t, state) {
        speed += ((state?.speed ?? 0) - speed) * (1 - Math.exp(-3.5 * dt));
        turn += ((state?.turn ?? 0) - turn) * (1 - Math.exp(-4 * dt));
        power += ((state?.powered ? 1 : 0) - power) * (1 - Math.exp(-7 * dt));
        if (state?.powered) nextSpout = Math.min(nextSpout, 3.6);

        // the bite: 0 -> open -> shut in 0.4 s
        let bite = 0;
        if (chompAge < 0.4) {
            chompAge += dt;
            const k = Math.min(1, chompAge / 0.4);
            bite = k < 0.55 ? Math.sin((k / 0.55) * Math.PI / 2) : Math.cos(((k - 0.55) / 0.45) * Math.PI / 2);
        }

        // swimming: one wave runs down the spine from head to flukes
        beat += dt * (1.3 + 4.2 * speed);
        const amp = 0.075 + 0.085 * Math.min(speed, 1.7);
        const breath = Math.sin(t * 1.1);
        root.position.y = 0.07 * breath + 0.05 * speed * Math.sin(beat - 0.6);
        root.rotation.x = amp * 0.22 * Math.sin(beat + 0.5) - 0.012 * speed;
        root.rotation.z = -0.2 * turn + 0.015 * Math.sin(t * 0.7);
        root.rotation.y = 0.05 * turn;

        head.rotation.x = -amp * 0.3 * Math.sin(beat + 0.9) - 0.2 * bite;
        head.rotation.y = 0.15 * turn;
        head.position.z = headZ + 0.35 * bite;
        jaw.rotation.x = 0.03 + 0.62 * bite;

        spine1.rotation.x = amp * 0.6 * Math.sin(beat);
        // (the small constants hold the flukes up near the surface, where they show)
        spine2.rotation.x = 0.04 + amp * 1.0 * Math.sin(beat - 0.55);
        spine3.rotation.x = 0.03 + amp * 1.2 * Math.sin(beat - 1.1);
        fluke.rotation.x = -0.07 + amp * 1.7 * Math.sin(beat - 1.9);
        // the tail swings away from the nose
        spine1.rotation.y = 0.1 * turn;
        spine2.rotation.y = 0.15 * turn;
        spine3.rotation.y = 0.16 * turn;
        fluke.rotation.y = 0.12 * turn;
        fluke.rotation.z = -0.14 * turn;

        const row = Math.sin(beat * 0.5) * (0.1 + 0.06 * speed);
        flipL.rotation.set(0.1 * row, 0.12 * speed + row, -0.1 + row - 0.12 * turn);
        flipR.rotation.set(0.1 * row, -0.12 * speed - row, 0.1 - row - 0.12 * turn);

        rage.scale.setScalar(0.72 + 0.28 * power);

        updateFoam(dt);
        updateSpray(dt);
    }

    update(0, 0);
    return { group: g, length: LENGTH, update, spout, chomp };
}
