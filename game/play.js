// The rules of the game: the whale, the squid, the ship and its harpoons.
//
// Phases
//   ambient  nobody is playing; the whale idles around behind the website
//   hunting  eat GOAL squid while the ship follows and throws the odd harpoon
//   powered  the whale can now ram the ship
//   sinking  the ship is going down
//   won      the ending card is showing
//   roam     the ship is gone; swim around and visit the islands

import * as THREE from 'three';
import { waveHeight } from './lib/stage.js';
import { C, rng } from './lib/kit.js';
import { createWhale } from './entities/whale.js';
import { createSquid } from './entities/squid.js';
import { createShip, createHarpoon } from './entities/ship.js';
import { WORLD_RADIUS } from './world.js';

export const GOAL = 3;

const WHALE_SPEED = 19;        // units per second at full throttle
const WHALE_TURN = 2.5;        // radians per second
const WHALE_HEAD = 3.8;        // how far ahead of the body centre the mouth is
const SHIP_SPEED = 10.5;
const SHIP_TURN = 0.6;
const SHIP_HOLD = 18;          // she circles at about this distance rather than running the whale over
const SHIP_HOLD_IDLE = 58;     // ... and much further off until the player starts swimming
const SHIP_KEEL = 5;           // for collisions the ship is a line this long either side of her middle
const TOUCH = 4.4;             // whale and ship touch when he is this close to that line
const EDGE_BAND = 14;          // the whale is slowed and turned over the last stretch of the map
const HARPOON_RANGE = 34;
const HARPOON_EVERY = 5.5;     // seconds between throws
const HARPOON_FLIGHT = 1.15;
const SQUID_COUNT = 6;
const SQUID_AREA = 170;        // squid live within this distance of the middle
const NEAR_ISLAND = 22;        // an island's card shows within this distance of its shore

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
};
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

// ---------------------------------------------------------------------------
// Foam: a pool of flat white blobs for wakes and splashes (one draw call).
// ---------------------------------------------------------------------------
function createFoam(capacity = 200) {
    const geometry = new THREE.CircleGeometry(1, 6).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
        color: C.foam, transparent: true, opacity: 0.5, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;

    const x = new Float32Array(capacity), z = new Float32Array(capacity);
    const vx = new Float32Array(capacity), vz = new Float32Array(capacity);
    const age = new Float32Array(capacity), life = new Float32Array(capacity);
    const size = new Float32Array(capacity);
    const m4 = new THREE.Matrix4();
    let next = 0;

    function emit(px, pz, pvx, pvz, psize, plife) {
        const i = next;
        next = (next + 1) % capacity;
        x[i] = px; z[i] = pz; vx[i] = pvx; vz[i] = pvz;
        size[i] = psize; life[i] = plife; age[i] = 0;
    }

    function burst(px, pz, count, spread, psize) {
        for (let i = 0; i < count; i++) {
            const a = (i / count) * TAU + px;
            emit(px, pz, Math.cos(a) * spread, Math.sin(a) * spread, psize * (0.7 + 0.3 * Math.sin(i * 2.4)), 1.1);
        }
    }

    function update(dt, t) {
        for (let i = 0; i < capacity; i++) {
            let s = 0;
            if (life[i] > 0) {
                age[i] += dt;
                const k = age[i] / life[i];
                if (k >= 1) {
                    life[i] = 0;
                } else {
                    x[i] += vx[i] * dt;
                    z[i] += vz[i] * dt;
                    s = size[i] * (k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8);
                }
            }
            m4.makeScale(s, 1, s);
            m4.setPosition(x[i], s > 0 ? waveHeight(x[i], z[i], t) + 0.22 : -50, z[i]);
            mesh.setMatrixAt(i, m4);
        }
        mesh.instanceMatrix.needsUpdate = true;
    }

    return { mesh, emit, burst, update };
}

// ---------------------------------------------------------------------------
export function createPlay(world, events = {}) {
    const { scene, islands } = world;
    const rand = rng(1851); // the year Moby-Dick was published
    let listener = null; // game/dev/debug.js can listen in
    const emitEvent = (name, ...args) => {
        if (events[name]) events[name](...args);
        if (listener) listener(name, ...args);
    };

    let phase = 'ambient';
    let eaten = 0;
    let wonTimer = 0;
    let bumpCooldown = 0;
    let edgeCooldown = 0;
    let wakeTimer = 0;
    let shipWakeTimer = 0;
    let nearIsland = null;
    let steered = false; // has the player swum at all this round?

    const foam = createFoam();
    scene.add(foam.mesh);

    // --- the whale -----------------------------------------------------------
    const whaleModel = createWhale();
    scene.add(whaleModel.group);
    const whale = { x: 30, z: 26, heading: -Math.PI / 2, speed: 0, turn: 0, boost: 0, kx: 0, kz: 0 };
    // (kx, kz) is the push he gets from bouncing off the ship; it dies away quickly
    const whaleState = { speed: 0, turn: 0, powered: false };

    // --- the ship ------------------------------------------------------------
    const shipModel = createShip();
    scene.add(shipModel.group);
    const ship = { x: -52, z: 58, heading: Math.PI / 2, speed: 0, turn: 0, cooldown: HARPOON_EVERY, afloat: true };
    const shipState = { speed: 0, turn: 0 };

    // --- harpoons ------------------------------------------------------------
    const harpoons = [0, 1, 2].map(() => {
        const model = createHarpoon();
        model.group.visible = false;
        scene.add(model.group);
        return { model, state: 'idle', t: 0, sx: 0, sy: 0, sz: 0, tx: 0, tz: 0 };
    });
    const aim = new THREE.Vector3();

    // --- squid ---------------------------------------------------------------
    const openWater = (x, z, margin) => {
        if (x * x + z * z > (WORLD_RADIUS - 20) ** 2) return false;
        for (const island of islands) {
            if (Math.hypot(x - island.x, z - island.z) < island.radius + margin) return false;
        }
        return true;
    };

    const squids = [];
    function findSquidSpot(squid, minFromWhale) {
        for (let tries = 0; tries < 60; tries++) {
            const a = rand() * TAU, r = Math.sqrt(rand()) * SQUID_AREA;
            const x = Math.cos(a) * r, z = Math.sin(a) * r;
            if (!openWater(x, z, 16)) continue;
            if (Math.hypot(x - whale.x, z - whale.z) < minFromWhale) continue;
            if (squids.some((other) => other !== squid && Math.hypot(x - other.x, z - other.z) < 60)) continue;
            squid.x = x;
            squid.z = z;
            return;
        }
    }
    for (let i = 0; i < SQUID_COUNT; i++) {
        const model = createSquid(i + 1);
        scene.add(model.group);
        const squid = { model, x: 0, z: 0, heading: rand() * TAU, speed: 0, scale: 1, alive: true, timer: 0, phase: rand() * TAU };
        findSquidSpot(squid, 45);
        squids.push(squid);
    }

    // -------------------------------------------------------------------------
    function placeShipAwayFromWhale(distance) {
        for (let tries = 0; tries < 40; tries++) {
            const a = rand() * TAU;
            const x = whale.x + Math.cos(a) * distance, z = whale.z + Math.sin(a) * distance;
            if (!openWater(x, z, 20)) continue;
            ship.x = x;
            ship.z = z;
            ship.heading = Math.atan2(whale.x - x, whale.z - z);
            return;
        }
        ship.x = 0;
        ship.z = 0;
    }

    function refloatShip(distance) {
        shipModel.reset();
        ship.afloat = true;
        ship.speed = 0;
        ship.cooldown = HARPOON_EVERY + 3;
        placeShipAwayFromWhale(distance);
    }

    function setEaten(n) {
        eaten = n;
        emitEvent('count', eaten);
    }

    // leave nothing over from the last round: harpoons in the air, timers, shoves
    function clearRound() {
        for (const h of harpoons) {
            h.state = 'idle';
            h.model.group.visible = false;
        }
        wonTimer = 0;
        bumpCooldown = 0;
        edgeCooldown = 0;
        whale.boost = 0;
        whale.kx = whale.kz = 0;
        steered = false;
        setEaten(0);
    }

    // --- phase changes, called by main.js -------------------------------------
    function begin() {
        if (!ship.afloat) refloatShip(85);
        clearRound();
        ship.cooldown = HARPOON_EVERY + 3; // a little grace before the first harpoon
        phase = 'hunting';
    }
    function again() {
        refloatShip(85);
        clearRound();
        phase = 'hunting';
    }
    function roam() {
        phase = 'roam';
    }
    function idle() {
        if (!ship.afloat) refloatShip(150);
        clearRound();
        phase = 'ambient';
        if (nearIsland) {
            nearIsland = null;
            emitEvent('near', null);
        }
    }

    // --- the whale -------------------------------------------------------------
    const ADRIFT = { x: 0, z: 0, throttle: 0, spout: false }; // while the ending card is up
    const pilot = { x: 0, z: 0, throttle: 0, spout: false };

    function autopilot(t) {
        // a slow figure-of-eight around the middle of the map
        const w = TAU / 80;
        const tt = t + 2;
        const px = 64 * Math.sin(w * tt), pz = 16 + 30 * Math.sin(2 * w * tt);
        const dx = px - whale.x, dz = pz - whale.z;
        const d = Math.hypot(dx, dz);
        pilot.x = dx;
        pilot.z = dz;
        pilot.throttle = clamp(d / 22, 0.12, 1);
        pilot.spout = false;
        return pilot;
    }

    // The whale is touching something solid; (nx, nz) points away from it. Lose speed
    // according to how squarely he meets it, and help him slide off to the nearer side.
    function graze(nx, nz, dt) {
        const hx = Math.sin(whale.heading), hz = Math.cos(whale.heading);
        const into = -(hx * nx + hz * nz);
        if (into <= 0) return;
        whale.speed *= 1 - Math.min(1, 2.5 * into * dt);
        const slip = clamp((hz * nx - hx * nz) * 6, -1, 1) * 0.6 * into * whale.speed * dt;
        whale.x -= nz * slip;
        whale.z += nx * slip;
    }

    function moveWhale(dt, input) {
        let turned = 0;
        let target = 0;
        let ix = input.x, iz = input.z, throttle = input.throttle;

        // near the edge of the chart the outward part of the stroke fades away
        const reach = Math.hypot(whale.x, whale.z);
        const k = clamp((reach - (WORLD_RADIUS - EDGE_BAND)) / EDGE_BAND, 0, 1);
        const out = k > 0 ? (ix * whale.x + iz * whale.z) / reach : 0;
        if (out > 0 && throttle > 0.02) {
            const before = Math.hypot(ix, iz);
            ix -= (whale.x / reach) * out * k;
            iz -= (whale.z / reach) * out * k;
            throttle *= Math.hypot(ix, iz) / before;
            if (k > 0.5 && out > 0.5 * before && edgeCooldown <= 0 && phase !== 'ambient') {
                edgeCooldown = 8;
                emitEvent('edge');
            }
        }

        if (throttle > 0.02 && (ix !== 0 || iz !== 0)) {
            const desired = Math.atan2(ix, iz);
            const diff = wrap(desired - whale.heading);
            const maxTurn = WHALE_TURN * dt;
            turned = clamp(diff, -maxTurn, maxTurn);
            whale.heading = wrap(whale.heading + turned);
            // ease off while turning hard, so the whale swings round instead of drifting wide
            target = WHALE_SPEED * Math.min(1, throttle) * (0.3 + 0.7 * Math.max(0, Math.cos(diff)));
            turned = maxTurn > 0 ? turned / maxTurn : 0;
        }
        whale.boost = Math.max(0, whale.boost - dt);
        if (whale.boost > 0) target = Math.max(target, WHALE_SPEED) * 1.35;
        whale.speed += (target - whale.speed) * ease(2.6, dt);
        whale.turn += (turned - whale.turn) * ease(6, dt);
        whale.x += (Math.sin(whale.heading) * whale.speed + whale.kx) * dt;
        whale.z += (Math.cos(whale.heading) * whale.speed + whale.kz) * dt;
        const fade = 1 - ease(3, dt);
        whale.kx *= fade;
        whale.kz *= fade;

        // islands are solid
        for (const island of islands) {
            const dx = whale.x - island.x, dz = whale.z - island.z;
            const d = Math.hypot(dx, dz) || 1;
            const min = island.radius + 3.2;
            if (d < min) {
                whale.x = island.x + (dx / d) * min;
                whale.z = island.z + (dz / d) * min;
                graze(dx / d, dz / d, dt);
            }
        }

        // the edge of the chart, in case he is carried over it (startled, or shoved)
        const r = Math.hypot(whale.x, whale.z);
        if (r > WORLD_RADIUS) {
            whale.x *= WORLD_RADIUS / r;
            whale.z *= WORLD_RADIUS / r;
            graze(-whale.x / WORLD_RADIUS, -whale.z / WORLD_RADIUS, dt);
        }
    }

    // --- the ship ----------------------------------------------------------------
    function moveShip(dt, t) {
        let vx = whale.x - ship.x, vz = whale.z - ship.z;
        const d = Math.hypot(vx, vz) || 1;
        vx /= d;
        vz /= d;

        // "loosely": the helmsman's attention wanders
        const drift = 0.5 * Math.sin(t * 0.23 + 1.7) + 0.3 * Math.sin(t * 0.11);
        const cs = Math.cos(drift), sn = Math.sin(drift);
        let sx = vx * cs - vz * sn, sz = vx * sn + vz * cs;

        // close enough: circle him slowly, whichever way she is already pointing,
        // and bear away if he comes closer still
        const hold = phase === 'ambient' || !steered ? SHIP_HOLD_IDLE : SHIP_HOLD;
        const circling = clamp((hold + 10 - d) / 12, 0, 1);
        if (circling > 0) {
            const way = Math.cos(ship.heading) * vx - Math.sin(ship.heading) * vz > 0 ? 1 : -1;
            const away = clamp((hold - d) / 8, 0, 1) * 2.5;
            sx = sx * (1 - circling) - vz * way * circling - vx * away;
            sz = sz * (1 - circling) + vx * way * circling - vz * away;
        }

        // steer around islands: push away from them and slide along the shore
        for (const island of islands) {
            const dx = ship.x - island.x, dz = ship.z - island.z;
            const di = Math.hypot(dx, dz) || 1;
            const k = clamp((island.radius + 30 - di) / 22, 0, 1);
            if (k > 0) {
                const nx = dx / di, nz = dz / di;
                const side = nx * vz - nz * vx > 0 ? 1 : -1;
                sx += (nx * 1.6 + -nz * side * 1.2) * k;
                sz += (nz * 1.6 + nx * side * 1.2) * k;
            }
        }
        // ... and stay on the chart
        const r = Math.hypot(ship.x, ship.z);
        const homeward = clamp((r - (WORLD_RADIUS - 25)) / 15, 0, 1) * 2;
        if (homeward > 0) {
            sx -= (ship.x / r) * homeward;
            sz -= (ship.z / r) * homeward;
        }

        const diff = wrap(Math.atan2(sx, sz) - ship.heading);
        const maxTurn = SHIP_TURN * dt;
        const turned = clamp(diff, -maxTurn, maxTurn);
        ship.heading = wrap(ship.heading + turned);
        ship.turn += ((maxTurn > 0 ? turned / maxTurn : 0) - ship.turn) * ease(2, dt);

        const target = SHIP_SPEED * (0.35 + 0.65 * Math.max(0, Math.cos(diff))) * (1 - 0.6 * circling);
        ship.speed += (target - ship.speed) * ease(0.9, dt);
        ship.x += Math.sin(ship.heading) * ship.speed * dt;
        ship.z += Math.cos(ship.heading) * ship.speed * dt;

        for (const island of islands) {
            const dx = ship.x - island.x, dz = ship.z - island.z;
            const di = Math.hypot(dx, dz) || 1;
            const min = island.radius + 8;
            if (di < min) {
                ship.x = island.x + (dx / di) * min;
                ship.z = island.z + (dz / di) * min;
            }
        }

        // harpoons
        if (steered) ship.cooldown -= dt; // nobody throws while the opening card is being read
        if (phase === 'hunting' && ship.cooldown <= 0 && d < HARPOON_RANGE && clearShot()) {
            throwHarpoon();
            ship.cooldown = HARPOON_EVERY;
        }

        // wake
        shipWakeTimer -= dt;
        if (shipWakeTimer <= 0 && ship.speed > 2) {
            shipWakeTimer = 0.28;
            const bx = ship.x - Math.sin(ship.heading) * 7, bz = ship.z - Math.cos(ship.heading) * 7;
            const px = Math.cos(ship.heading), pz = -Math.sin(ship.heading);
            foam.emit(bx + px * 1.2, bz + pz * 1.2, px * 0.9, pz * 0.9, 1.5, 2.6);
            foam.emit(bx - px * 1.2, bz - pz * 1.2, -px * 0.9, -pz * 0.9, 1.5, 2.6);
        }
    }

    // is the water between ship and whale free of islands?
    function clearShot() {
        const dx = whale.x - ship.x, dz = whale.z - ship.z;
        const dd = dx * dx + dz * dz || 1;
        for (const island of islands) {
            const k = clamp(((island.x - ship.x) * dx + (island.z - ship.z) * dz) / dd, 0, 1);
            if (Math.hypot(ship.x + dx * k - island.x, ship.z + dz * k - island.z) < island.radius) return false;
        }
        return true;
    }

    function throwHarpoon() {
        const h = harpoons.find((it) => it.state === 'idle');
        if (!h) return;
        h.state = 'flying';
        h.t = 0;
        h.sx = ship.x;
        h.sy = 3.2;
        h.sz = ship.z;
        // lead the whale, but never by enough: only the best throws catch him at full speed
        const lead = HARPOON_FLIGHT * (0.35 + 0.6 * rand());
        h.tx = whale.x + Math.sin(whale.heading) * whale.speed * lead;
        h.tz = whale.z + Math.cos(whale.heading) * whale.speed * lead;
        h.model.group.visible = true;
        emitEvent('throw');
    }

    function harpoonAt(h, k, out) {
        out.set(
            h.sx + (h.tx - h.sx) * k,
            h.sy * (1 - k) + 0.3 * k + 7 * 4 * k * (1 - k),
            h.sz + (h.tz - h.sz) * k,
        );
        return out;
    }

    function moveHarpoons(dt) {
        for (const h of harpoons) {
            if (h.state === 'idle') continue;
            const g = h.model.group;
            h.t += dt;
            if (h.state === 'flying') {
                const k = Math.min(1, h.t / HARPOON_FLIGHT);
                harpoonAt(h, k, g.position);
                g.lookAt(harpoonAt(h, k + 0.04, aim)); // may look past the end, so it stays nose down
                if (k >= 1) {
                    foam.burst(h.tx, h.tz, 7, 2.6, 1.3);
                    const hit =
                        Math.hypot(h.tx - whale.x, h.tz - whale.z) < 3.6 ||
                        Math.hypot(
                            h.tx - (whale.x + Math.sin(whale.heading) * WHALE_HEAD),
                            h.tz - (whale.z + Math.cos(whale.heading) * WHALE_HEAD),
                        ) < 3;
                    if (hit && phase === 'hunting') {
                        const lost = eaten > 0;
                        if (lost) setEaten(eaten - 1);
                        whale.boost = 1.6;
                        whaleModel.spout();
                        emitEvent('harpooned', lost);
                        h.state = 'idle';
                        g.visible = false;
                    } else {
                        h.state = 'sinking';
                        h.t = 0;
                    }
                }
            } else if (h.state === 'sinking') {
                g.translateZ(3 * dt); // slips under the way it was pointing
                if (h.t > 2) {
                    h.state = 'idle';
                    g.visible = false;
                }
            }
        }
    }

    // --- whale meets ship ------------------------------------------------------------
    const gap = { x: 0, z: 0, d: 0 };

    // the shortest way from the ship's keel to a point (gap.x, gap.z is a unit vector)
    function gapFromShip(px, pz) {
        const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading);
        const k = clamp((px - ship.x) * fx + (pz - ship.z) * fz, -SHIP_KEEL, SHIP_KEEL);
        const dx = px - (ship.x + fx * k), dz = pz - (ship.z + fz * k);
        gap.d = Math.hypot(dx, dz);
        gap.x = gap.d > 1e-3 ? dx / gap.d : fz;
        gap.z = gap.d > 1e-3 ? dz / gap.d : -fx;
        return gap.d;
    }

    function meetShip() {
        const fx = Math.sin(whale.heading), fz = Math.cos(whale.heading);
        // his head usually gets there first, but he can be caught broadside too
        const dHead = gapFromShip(whale.x + fx * WHALE_HEAD, whale.z + fz * WHALE_HEAD);
        if (gapFromShip(whale.x, whale.z) > dHead) gapFromShip(whale.x + fx * WHALE_HEAD, whale.z + fz * WHALE_HEAD);
        if (gap.d > TOUCH) return;

        // she is solid, and he bounces off
        whale.x += gap.x * (TOUCH - gap.d);
        whale.z += gap.z * (TOUCH - gap.d);
        const push = -(fx * gap.x + fz * gap.z) * whale.speed; // how hard he is swimming at her
        const closing = -((fx * whale.speed + whale.kx) * gap.x + (fz * whale.speed + whale.kz) * gap.z);
        if (closing > 1) {
            whale.speed *= 0.25;
            whale.kx = gap.x * 12;
            whale.kz = gap.z * 12;
        }

        // it only counts if he meant it, not if she drifts into him while he rests
        if (push < 3) return;
        if (phase === 'powered') {
            phase = 'sinking';
            ship.afloat = false;
            ship.speed = 0;
            shipModel.sink();
            foam.burst(ship.x, ship.z, 12, 4.5, 2.2);
            whaleModel.spout();
            emitEvent('ram');
        } else if (phase === 'hunting' && bumpCooldown <= 0) {
            bumpCooldown = 4;
            emitEvent('bump', GOAL - eaten);
        }
    }

    // --- squid -------------------------------------------------------------------------
    const squidMayGo = (x, z) => x * x + z * z < SQUID_AREA * SQUID_AREA && openWater(x, z, 9);

    function moveSquid(dt, t) {
        const hx = whale.x + Math.sin(whale.heading) * WHALE_HEAD;
        const hz = whale.z + Math.cos(whale.heading) * WHALE_HEAD;
        const hungry = phase === 'hunting' || phase === 'powered' || phase === 'roam';

        for (const squid of squids) {
            squid.timer += dt;
            if (!squid.alive) {
                squid.scale = Math.max(0, 1 - squid.timer / 0.22);
                if (squid.timer > 5) {
                    findSquidSpot(squid, 70);
                    squid.alive = true;
                    squid.timer = 0;
                    squid.scale = 0;
                }
            } else {
                squid.scale = Math.min(1, squid.scale + dt * 1.6);
                const dx = squid.x - whale.x, dz = squid.z - whale.z;
                const dw = Math.hypot(dx, dz);
                let target = 0.9;
                if (hungry && dw < 13) {
                    // dart away from the whale, though never fast enough to escape
                    const away = Math.atan2(dx, dz);
                    squid.heading = wrap(squid.heading + clamp(wrap(away - squid.heading), -3 * dt, 3 * dt));
                    target = 6;
                } else {
                    squid.heading = wrap(squid.heading + 0.5 * Math.sin(t * 0.37 + squid.phase) * dt);
                }
                squid.speed += (target - squid.speed) * ease(2.5, dt);
                const nx = squid.x + Math.sin(squid.heading) * squid.speed * dt;
                const nz = squid.z + Math.cos(squid.heading) * squid.speed * dt;
                if (squidMayGo(nx, nz)) {
                    squid.x = nx;
                    squid.z = nz;
                } else {
                    // at a shore: slip along it if possible, and turn round
                    if (squidMayGo(nx, squid.z)) squid.x = nx;
                    else if (squidMayGo(squid.x, nz)) squid.z = nz;
                    squid.heading = wrap(squid.heading + 2.5 * dt);
                }

                if (hungry && (Math.hypot(squid.x - hx, squid.z - hz) < 3.1 || dw < 2.4)) {
                    squid.alive = false;
                    squid.timer = 0;
                    whaleModel.chomp();
                    foam.burst(squid.x, squid.z, 6, 2, 1);
                    if (phase === 'hunting') {
                        setEaten(eaten + 1);
                        emitEvent('eat', eaten);
                        if (eaten >= GOAL) {
                            phase = 'powered';
                            whaleModel.spout();
                            emitEvent('powered');
                        }
                    }
                }
            }

            const g = squid.model.group;
            g.visible = squid.scale > 0.01;
            g.position.set(squid.x, waveHeight(squid.x, squid.z, t) * 0.9, squid.z);
            g.rotation.y = squid.heading;
            g.scale.setScalar(Math.max(0.01, squid.scale));
            squid.model.update(dt, t);
        }
    }

    // --- one frame ---------------------------------------------------------------------
    function update(dt, t, input) {
        bumpCooldown -= dt;
        edgeCooldown -= dt;

        const steering = phase === 'ambient' ? autopilot(t) : phase === 'won' ? ADRIFT : input;
        if (phase !== 'ambient' && steering.throttle > 0) steered = true;
        moveWhale(dt, steering);
        if (steering.spout) whaleModel.spout();

        if (ship.afloat) {
            moveShip(dt, t);
            meetShip();
        } else if (phase === 'sinking' && !shipModel.sunk) {
            meetShip(); // still solid while she goes down
        } else if (phase === 'sinking') {
            wonTimer += dt;
            if (wonTimer > 2.4) {
                wonTimer = 0;
                phase = 'won';
                emitEvent('won');
            }
        }
        moveHarpoons(dt);
        moveSquid(dt, t);

        // the whale's wake
        wakeTimer -= dt;
        if (wakeTimer <= 0 && whale.speed > 3) {
            wakeTimer = 0.11;
            const bx = whale.x - Math.sin(whale.heading) * 4.6, bz = whale.z - Math.cos(whale.heading) * 4.6;
            const px = Math.cos(whale.heading), pz = -Math.sin(whale.heading);
            const s = 0.6 + whale.speed / WHALE_SPEED;
            foam.emit(bx + px, bz + pz, px * 1.3, pz * 1.3, s, 1.9);
            foam.emit(bx - px, bz - pz, -px * 1.3, -pz * 1.3, s, 1.9);
        }
        foam.update(dt, t);

        // put the models where the simulation says they are
        whaleState.speed = whale.speed / WHALE_SPEED;
        whaleState.turn = whale.turn;
        whaleState.powered = phase === 'powered' || phase === 'sinking';
        whaleModel.group.position.set(whale.x, waveHeight(whale.x, whale.z, t) * 0.5, whale.z);
        whaleModel.group.rotation.y = whale.heading;
        whaleModel.update(dt, t, whaleState);

        shipState.speed = ship.afloat ? ship.speed / SHIP_SPEED : 0;
        shipState.turn = ship.afloat ? ship.turn : 0;
        shipModel.group.position.set(ship.x, waveHeight(ship.x, ship.z, t) * 0.45, ship.z);
        shipModel.group.rotation.y = ship.heading;
        shipModel.update(dt, t, shipState);

        // which island, if any, are we visiting?
        // (the ending card has the stage to itself)
        let near = null;
        if (phase !== 'ambient' && phase !== 'won') {
            for (const island of islands) {
                // a little further to leave than to arrive, so the card cannot flicker
                const reach = island.radius + NEAR_ISLAND + (island === nearIsland ? 4 : 0);
                if (Math.hypot(whale.x - island.x, whale.z - island.z) < reach) near = island;
            }
        }
        if (near !== nearIsland) {
            nearIsland = near;
            emitEvent('near', near);
        }
    }

    return {
        whale,
        ship,
        squids,
        get phase() { return phase; },
        get eaten() { return eaten; },
        begin,
        again,
        roam,
        idle,
        update,
        // used by game/dev/debug.js only
        debug: {
            setEaten(n) {
                setEaten(n);
                if (n >= GOAL && phase === 'hunting') {
                    phase = 'powered';
                    emitEvent('powered');
                }
            },
            throwHarpoon,
            harpoons,
            listen(fn) { listener = fn; },
            win() {
                ship.afloat = false;
                shipModel.sink();
                phase = 'won';
                emitEvent('won');
            },
        },
    };
}
