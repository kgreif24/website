// The stage every model stands on: light, haze and the sea itself.
// Shared by the real game (game/main.js) and the model previewer (game/dev/preview.html).

import * as THREE from 'three';
import { C } from './kit.js';

export const HAZE_COLOR = 0xbfdfec;   // distant sea haze / clear colour
export const SEABED_COLOR = 0x0b3a5c; // what shows through the water

// ---------------------------------------------------------------------------
// Light: a soft sky fill plus one warm sun that casts the shadows.
// ---------------------------------------------------------------------------
export function createLights(scene, { shadows = true, shadowSpan = 110 } = {}) {
    const sky = new THREE.HemisphereLight(0xe6f4fb, 0x7d9aa6, 1.7);
    scene.add(sky);

    const sun = new THREE.DirectionalLight(0xfff0d2, 2.3);
    const offset = new THREE.Vector3(-70, 110, 55).multiplyScalar(2.2);
    sun.position.copy(offset);
    sun.castShadow = shadows;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 700;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.35;
    scene.add(sun, sun.target);

    // The shadows are drawn inside a square box around the point the sun aims at.
    function cover(span) {
        const box = sun.shadow.camera;
        box.left = -span;
        box.right = span;
        box.top = span;
        box.bottom = -span;
        box.updateProjectionMatrix();
    }
    cover(shadowSpan);

    return {
        sky,
        sun,
        cover,
        // centre the shadow box on (x, z)
        follow(x, z) {
            sun.target.position.set(x, 0, z);
            sun.position.set(x + offset.x, offset.y, z + offset.z);
        },
    };
}

// ---------------------------------------------------------------------------
// Sea. One function gives the wave height anywhere, so boats and whales can
// bob on exactly the surface that is drawn.
// ---------------------------------------------------------------------------
export function waveHeight(x, z, t) {
    return (
        0.34 * Math.sin(x * 0.105 + t * 0.85) +
        0.26 * Math.sin(z * 0.16 - t * 1.05 + 1.3) +
        0.17 * Math.sin((x + z) * 0.21 + t * 1.5 + 0.4) +
        0.1 * Math.sin((x - z * 0.6) * 0.33 - t * 1.9)
    );
}
const WAVE_MAX = 0.87; // the most waveHeight() can return

// createWater({ size, cell }) -> { group, update(t, centreX, centreZ) }
// A faceted, slightly see-through sheet centred on (centreX, centreZ). Every
// triangle is its own flat facet with its own slowly shimmering tint, which is
// what makes it read as a paper-craft sea rather than a smooth gradient. The
// waves are anchored to the world, not to the sheet, so moving the sheet is
// invisible. (The game keeps it at the origin; the previewer does too.)
export function createWater({ size = 440, cell = 5 } = {}) {
    const n = Math.round(size / cell);      // cells per side
    const side = n + 1;                     // grid points per side
    const half = n / 2;

    // Small repeating tables keyed by WORLD grid index: sideways nudges that make
    // the facets irregular, and a phase + shade for each facet's shimmer.
    const J = 32;
    const jx = new Float32Array(J * J), jz = new Float32Array(J * J), chop = new Float32Array(J * J);
    const phase = new Float32Array(J * J * 2), shade = new Float32Array(J * J * 2);
    let seed = 12345;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < J * J; i++) {
        jx[i] = (rand() - 0.5) * cell * 0.7;
        jz[i] = (rand() - 0.5) * cell * 0.7;
        chop[i] = rand() * Math.PI * 2;
    }
    for (let i = 0; i < J * J * 2; i++) {
        phase[i] = rand() * Math.PI * 2;
        shade[i] = (rand() - 0.5) * 0.11;
    }

    // grid point positions, refreshed every frame
    const px = new Float32Array(side * side), py = new Float32Array(side * side), pz = new Float32Array(side * side);

    // two triangles per cell, three corners each, nothing shared
    const positions = new Float32Array(n * n * 18);
    const colors = new Float32Array(n * n * 18);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const trough = new THREE.Color(C.seaDeep).lerp(new THREE.Color(C.seaPrimary), 0.82);
    const crest = new THREE.Color(C.seaPrimary).lerp(new THREE.Color(C.seaLight), 0.8);

    const material = new THREE.MeshLambertMaterial({
        vertexColors: true,
        flatShading: true,
        transparent: true,
        opacity: 0.86,
    });
    const sheet = new THREE.Mesh(geometry, material);
    sheet.receiveShadow = true;
    sheet.frustumCulled = false;
    sheet.renderOrder = 1;

    // An opaque floor so the see-through water has deep blue behind it.
    const bed = new THREE.Mesh(
        new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: SEABED_COLOR }),
    );
    bed.position.y = -7;
    bed.frustumCulled = false;

    const group = new THREE.Group();
    group.add(bed, sheet);

    const wrapJ = (v) => ((v % J) + J) % J;

    function update(t, centreX = 0, centreZ = 0) {
        const cx = Math.round(centreX / cell), cz = Math.round(centreZ / cell);

        // 1. where every grid point is right now
        for (let j = 0; j < side; j++) {
            const iz = j - half + cz;
            const row = wrapJ(iz) * J;
            for (let i = 0; i < side; i++) {
                const ix = i - half + cx;
                const k = wrapJ(ix) + row;
                const x = ix * cell + jx[k], z = iz * cell + jz[k];
                const p = i + j * side;
                px[p] = x;
                pz[p] = z;
                py[p] = waveHeight(x, z, t) + 0.1 * Math.sin(t * 1.3 + chop[k]);
            }
        }

        // 2. the facets
        let o = 0;
        for (let j = 0; j < n; j++) {
            const iz = j - half + cz;
            const row = wrapJ(iz) * J;
            for (let i = 0; i < n; i++) {
                const ix = i - half + cx;
                const a = i + j * side, b = a + 1, c = a + side, d = c + 1;
                const f = (wrapJ(ix) + row) * 2;
                // alternate the diagonal so the facets do not line up in stripes
                const flip = (ix + iz) & 1;
                const t0 = a, t1 = c, t2 = flip ? d : b;       // first triangle
                const u0 = flip ? a : b, u1 = flip ? d : c, u2 = flip ? b : d; // second
                for (let tri = 0; tri < 2; tri++) {
                    const v0 = tri ? u0 : t0, v1 = tri ? u1 : t1, v2 = tri ? u2 : t2;
                    let k = ((py[v0] + py[v1] + py[v2]) / 3 / WAVE_MAX) * 0.5 + 0.5;
                    k = k < 0 ? 0 : k > 1 ? 1 : k;
                    const glint = 1 + shade[f + tri] + 0.055 * Math.sin(t * 0.9 + phase[f + tri]);
                    const r = (trough.r + (crest.r - trough.r) * k) * glint;
                    const g = (trough.g + (crest.g - trough.g) * k) * glint;
                    const bl = (trough.b + (crest.b - trough.b) * k) * glint;
                    positions[o] = px[v0]; positions[o + 1] = py[v0]; positions[o + 2] = pz[v0];
                    positions[o + 3] = px[v1]; positions[o + 4] = py[v1]; positions[o + 5] = pz[v1];
                    positions[o + 6] = px[v2]; positions[o + 7] = py[v2]; positions[o + 8] = pz[v2];
                    colors[o] = r; colors[o + 1] = g; colors[o + 2] = bl;
                    colors[o + 3] = r; colors[o + 4] = g; colors[o + 5] = bl;
                    colors[o + 6] = r; colors[o + 7] = g; colors[o + 8] = bl;
                    o += 9;
                }
            }
        }
        geometry.attributes.position.needsUpdate = true;
        geometry.attributes.color.needsUpdate = true;
        bed.position.set(cx * cell, -7, cz * cell);
    }
    update(0, 0, 0);

    return { group, sheet, update };
}

// A flat ring of foam lying on the water, e.g. the ripple around a squid.
// `outline(angle)` scales the radius, for rings that are not quite round.
export function foamRing(radius, outline = () => 1, width = 1.6, sides = 48) {
    const positions = [];
    const ring = (a, r) => [Math.cos(a) * r * outline(a), 0, Math.sin(a) * r * outline(a)];
    for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
        const p0 = ring(a0, radius), p1 = ring(a1, radius);
        const q0 = ring(a0, radius + width), q1 = ring(a1, radius + width);
        positions.push(...p0, ...q1, ...q0, ...p0, ...p1, ...q1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshBasicMaterial({
        color: C.foam, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geometry, material);
    m.renderOrder = 2;
    m.userData.keep = true;
    return m;
}
