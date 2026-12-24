// A small, friendly giant squid: the whale's dinner.
//
//     const squid = createSquid(seed);   // seed varies phase, size and tint
//     squid.update(dt, t);
//
// Faces +Z (the tip of the mantle leads). Like the whale it is one skinned mesh:
// a mantle bone, a head bone and three bones along each of the ten limbs.

import * as THREE from 'three';
import { C, mesh, ball, group, rng } from '../lib/kit.js';
import { foamRing } from '../lib/stage.js';
import { riggedMesh, loft } from './whale.js';

const MANTLE = 0, HEAD = 1, LIMBS = 2, JOINTS = 3;

// Eight arms fanned out behind the head, then the two long tentacles.
// { yaw: which way it trails, y: height at the root, len, r: thickness }
const limbs = [];
for (let i = 0; i < 8; i++) {
    const k = i / 7 - 0.5;
    limbs.push({ yaw: k * 2.3, x: -k * 0.72, y: i % 2 ? 0.3 : 0.14, len: 1.4, r: 0.17 });
}
limbs.push({ yaw: -0.34, x: 0.14, y: 0.36, len: 2.1, r: 0.11, club: true });
limbs.push({ yaw: 0.34, x: -0.14, y: 0.36, len: 2.1, r: 0.11, club: true });
const ROOT_Z = -0.42;

function buildParts() {
    const parts = [];

    // torpedo mantle, a darker saddle, and two tail fins at the tip
    parts.push([loft([
        [-0.12, 0.4, 0.62, -0.32, 2],
        [0.15, 0.56, 0.8, -0.44, 2],
        [0.6, 0.57, 0.82, -0.44, 2],
        [1.05, 0.44, 0.7, -0.32, 2],
        [1.45, 0.22, 0.48, -0.08, 2],
        [1.7, 0.04, 0.26, 0.14, 2],
    ], 10, C.coral, C.coralDark, 0.35), MANTLE]);
    for (const side of [-1, 1]) {
        const fin = new THREE.BufferGeometry();
        const a = [side * 0.12, 0.3, 1.62], b = [side * 0.85, 0.36, 1.12], c = [side * 0.3, 0.34, 0.72], up = [side * 0.34, 0.46, 1.12], dn = [side * 0.34, 0.24, 1.12];
        const tri = (p, q, r) => (side > 0 ? [...p, ...q, ...r] : [...p, ...r, ...q]);
        fin.setAttribute('position', new THREE.Float32BufferAttribute([
            ...tri(a, b, up), ...tri(b, c, up), ...tri(b, a, dn), ...tri(c, b, dn)], 3));
        fin.computeVertexNormals();
        parts.push([mesh(fin, C.coralDark), MANTLE]);
    }
    for (const [x, z, r] of [[0.12, 0.75, 0.13], [-0.2, 0.42, 0.1], [0.2, 0.3, 0.08], [-0.1, 1.08, 0.08]]) {
        parts.push([ball(r, C.coralDark, { x, y: 0.79 - Math.max(0, z - 0.6) * 0.28 - Math.abs(x) * 0.12, z, s: [1, 0.35, 1] }, 0), MANTLE]);
    }

    // head with big eyes that look up and out
    parts.push([ball(0.44, C.coral, { y: 0.16, z: -0.26, s: [1, 0.85, 0.9] }), HEAD]);
    for (const side of [-1, 1]) {
        parts.push([group({ x: side * 0.42, y: 0.42, z: -0.24 },
            ball(0.29, C.white),
            ball(0.19, C.black, { x: side * 0.1, y: 0.17, z: 0.05 }),
            ball(0.06, C.white, { x: side * 0.06, y: 0.33, z: 0.13 }, 0)), HEAD]);
    }

    // limbs, modelled trailing straight back and then turned to their yaw
    limbs.forEach((limb, i) => {
        const { len, r, club } = limb;
        const rings = [];
        for (let k = 0; k <= 6; k++) {
            const f = k / 6;
            let w = r * (1 - 0.72 * f);
            if (club) w = f > 0.7 ? r * (f > 0.95 ? 0.5 : 1.7) : r * 0.75;
            rings.push([-f * len, w, w, -w, 2]);
        }
        const tube = loft(rings, 5, i % 2 ? C.coral : C.coralDark, undefined, -1);
        const cos = Math.cos(limb.yaw), sin = Math.sin(limb.yaw);
        parts.push([group({ x: limb.x, y: limb.y, z: ROOT_Z, ry: limb.yaw }, tube), (x, y, z, out) => {
            const along = -((x - limb.x) * sin + (z - ROOT_Z) * cos) / len;
            const f = Math.min(JOINTS - 1, Math.max(0, along * JOINTS - 0.5));
            const j = Math.min(JOINTS - 2, Math.floor(f));
            out[0] = LIMBS + i * JOINTS + j; out[1] = out[0] + 1; out[2] = f - j;
        }]);
    });
    return parts;
}

export function createSquid(seed = 1) {
    const rand = rng(seed * 7919 + 13);
    const phase = rand.range(0, Math.PI * 2);
    const tempo = rand.range(0.9, 1.12);
    const size = rand.range(0.86, 0.99);

    const g = new THREE.Group();
    g.name = 'squid';
    const body = new THREE.Group();
    g.add(body);

    const bones = Array.from({ length: LIMBS + limbs.length * JOINTS }, () => new THREE.Bone());
    const mantle = bones[MANTLE], head = bones[HEAD];
    mantle.position.set(0, 0.15, -0.1);
    head.position.set(0, 0.15, -0.2);
    body.add(mantle, head);
    limbs.forEach((limb, i) => {
        for (let j = 0; j < JOINTS; j++) {
            const bone = bones[LIMBS + i * JOINTS + j];
            if (j === 0) {
                bone.position.set(limb.x, limb.y, ROOT_Z);
                bone.rotation.order = 'YXZ';
                bone.rotation.y = limb.yaw;
                body.add(bone);
            } else {
                bone.position.z = -limb.len / JOINTS;
                bones[LIMBS + i * JOINTS + j - 1].add(bone);
            }
        }
    });

    // push the coral towards pink, slightly differently for each one
    const tint = new THREE.Color(1.2 + rand.range(-0.05, 0.05), 1.18 + rand.range(-0.08, 0.06), 1.6 + rand.range(-0.15, 0.15));
    riggedMesh(body, bones, buildParts(), new THREE.MeshLambertMaterial({ color: tint, vertexColors: true, flatShading: true }));
    body.scale.setScalar(size);

    // a faint ripple around it, which also helps to spot it across the water
    const ripple = foamRing(1.35, (a) => 1 + 0.1 * Math.sin(a * 3 + phase), 0.16, 20);
    ripple.position.y = 0.35;
    ripple.material.forceSinglePass = true; // it is double-sided; one pass is enough
    g.add(ripple);

    function update(dt, t) {
        const a = t * 2.6 * tempo + phase;
        // jetting: squeeze quickly, refill slowly
        const jet = Math.sin(a + 0.5 * Math.sin(a));
        mantle.scale.set(1 + 0.07 * jet, 1 + 0.07 * jet, 1 - 0.05 * jet);
        body.position.y = 0.12 + 0.08 * Math.sin(t * 1.3 * tempo + phase);
        body.position.z = -0.08 * jet;
        body.rotation.x = 0.05 * Math.sin(a * 0.5);
        body.rotation.z = 0.06 * Math.sin(t * 0.9 * tempo + phase * 2);

        for (let i = 0; i < limbs.length; i++) {
            const limb = limbs[i], first = LIMBS + i * JOINTS;
            const lag = i * 1.3;
            // arms fan open as the mantle refills and sweep together on the squeeze
            bones[first].rotation.y = limb.yaw * (1 + 0.14 * jet) + 0.07 * Math.sin(a - lag);
            bones[first].rotation.x = -0.07 + 0.06 * Math.sin(a * 0.8 - lag);
            for (let j = 1; j < JOINTS; j++) {
                bones[first + j].rotation.y = -limb.yaw * 0.12 + 0.34 * Math.sin(a - lag - j * 1.1);
                bones[first + j].rotation.x = 0.12 * Math.sin(a * 0.8 - lag - j);
            }
        }

        const r = (t * 0.45 * tempo + phase) % 1;
        ripple.scale.set(0.8 + 0.45 * r, 1, (0.8 + 0.45 * r) * 1.35);
        ripple.material.opacity = 0.5 * Math.min(1, r * 5) * (1 - r);
    }

    update(0, 0);
    return { group: g, radius: 1.6, update };
}
