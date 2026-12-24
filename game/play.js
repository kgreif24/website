// The rules of the game: the whale, the squid, the ship and its harpoons.
//
// Phases
//   ambient  nobody is playing; the whale idles around behind the website
//   hunting  eat GOAL squid while the ship follows and throws the odd harpoon
//   powered  the whale can now ram the ship
//   sinking  the ship is going down
//   won      the ending card is showing
//   roam     the ship is gone; swim around and visit the islands
//
// The sea is exactly what is on screen: world.bounds is the open rectangle and the
// islands sit in its corners. Both change whenever the window does, so positions are
// always read from `world`, never remembered; relayout() tidies up after a change.

import * as THREE from 'three';
import { waveHeight } from './lib/stage.js';
import { C, rng } from './lib/kit.js';
import { createWhale } from './entities/whale.js';
import { createSquid } from './entities/squid.js';
import { createShip, createHarpoon } from './entities/ship.js';

export const GOAL = 3;

const WHALE_SPEED = 13;        // units per second at full throttle
const WHALE_TURN = 2.5;        // radians per second
const WHALE_HEAD = 3.8;        // how far ahead of the body centre the mouth is
const WHALE_ROOM = { shore: 3.2, gap: 12 };
const EDGE_BAND = 8;           // the whale is slowed and turned over the last stretch of open water
const SHIP_SPEED = 6.5;
const SHIP_TURN = 0.4;
const SHIP_HOLD = 16;          // she circles at about this distance rather than running the whale over
const SHIP_HOLD_IDLE = 48;     // ... and much further off until the player starts swimming
const SHIP_KEEL = 5;           // for collisions the ship is a line this long either side of her middle
const SHIP_ROOM = { shore: 8, gap: 30 };
const TOUCH = 4.4;             // whale and ship touch when he is this close to her keel line
const HARPOON_RANGE = 38;
const HARPOON_EVERY = 5;       // seconds between throws
const HARPOON_GRACE = 5;       // ... and before the first one
const HARPOON_FLIGHT = 1.3;
const SQUID_COUNT = 4;
const SQUID_SCALE = 1.35;
const SQUID_APART = 35;        // new squid keep this far from the others
const SQUID_FLEE = 3.5;
const SQUID_ROOM = { shore: 10, gap: 24 };
const NEAR_ISLAND = 14;        // an island's card shows within this distance of its shore

// The ROOMs above: how close to an island something may come, and the narrowest gap
// between an island and the edge of the screen that it may swim into.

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
    const { scene, islands, bounds } = world;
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
    let edgePush = 0;    // seconds spent swimming hard against the edge of the screen
    let wakeTimer = 0;
    let shipWakeTimer = 0;
    let nearIsland = null;
    let steered = false; // has the player swum at all this round?

    const foam = createFoam();
    scene.add(foam.mesh);

    // --- the whale -----------------------------------------------------------
    const whaleModel = createWhale();
    scene.add(whaleModel.group);
    const whale = { x: 0, z: 0, heading: -Math.PI / 2, speed: 0, turn: 0, boost: 0, kx: 0, kz: 0 };
    // (kx, kz) is the push he gets from bouncing off the ship; it dies away quickly
    const whaleState = { speed: 0, turn: 0, powered: false };

    // --- the ship ------------------------------------------------------------
    const shipModel = createShip();
    scene.add(shipModel.group);
    const ship = { x: 0, z: 0, heading: Math.PI / 2, speed: 0, turn: 0, cooldown: HARPOON_GRACE, afloat: true, arriving: false };
    const shipState = { speed: 0, turn: 0 };

    // --- harpoons ------------------------------------------------------------
    const harpoons = [0, 1, 2].map(() => {
        const model = createHarpoon();
        model.group.visible = false;
        model.group.scale.setScalar(1.6); // larger than life, or nobody would see it coming
        scene.add(model.group);
        return { model, state: 'idle', t: 0, sx: 0, sy: 0, sz: 0, tx: 0, tz: 0 };
    });
    const aim = new THREE.Vector3();

    // --- squid ---------------------------------------------------------------
    // --- where there is room to be --------------------------------------------
    const off = { x: 0, z: 0, d: 0 };

    // How far a point is from the middle of an island, and which way is out (a unit
    // vector). Where the gap between the island and the screen edge is too narrow for
    // `room`, the island counts as reaching all the way to that edge, so nothing can
    // slip in behind it and get stuck. d is negative deep inside such a corner.
    function fromIsland(island, x, z, room) {
        const slack = island.radius + room.gap;
        const dx = x - island.x, dz = z - island.z;
        const shutX = dx < 0 ? island.x - slack < bounds.minX : island.x + slack > bounds.maxX;
        const shutZ = dz < 0 ? island.z - slack < bounds.minZ : island.z + slack > bounds.maxZ;
        const ex = shutX ? 0 : dx, ez = shutZ ? 0 : dz;
        off.d = Math.hypot(ex, ez);
        if (off.d > 1e-6) {
            off.x = ex / off.d;
            off.z = ez / off.d;
        } else {
            const sideways = Math.abs(dx) < Math.abs(dz);
            off.d = -Math.min(Math.abs(dx), Math.abs(dz));
            off.x = sideways ? (dx < 0 ? 1 : -1) : 0;
            off.z = sideways ? 0 : (dz < 0 ? 1 : -1);
        }
        return off;
    }

    const onScreen = (x, z, inset) =>
        x > bounds.minX + inset && x < bounds.maxX - inset && z > bounds.minZ + inset && z < bounds.maxZ - inset;

    function openWater(x, z, room, inset = 0, extra = 0) {
        if (!onScreen(x, z, inset)) return false;
        for (const island of islands) {
            if (fromIsland(island, x, z, room).d < island.radius + room.shore + extra) return false;
        }
        return true;
    }

    // move something back into open water, by as little as possible
    function pullInside(thing, room) {
        for (let i = 0; i < 4; i++) {
            thing.x = clamp(thing.x, bounds.minX, bounds.maxX);
            thing.z = clamp(thing.z, bounds.minZ, bounds.maxZ);
            for (const island of islands) {
                const { x, z, d } = fromIsland(island, thing.x, thing.z, room);
                const short = island.radius + room.shore - d;
                if (short > 0) {
                    thing.x += x * short;
                    thing.z += z * short;
                }
            }
        }
    }

    const randomX = () => bounds.minX + rand() * (bounds.maxX - bounds.minX);
    const randomZ = () => bounds.minZ + rand() * (bounds.maxZ - bounds.minZ);

    const squids = [];
    function findSquidSpot(squid, minFromWhale) {
        // ask for less and less until something fits
        for (let tries = 0; tries < 120; tries++) {
            const k = 1 - tries / 150;
            const x = randomX(), z = randomZ();
            if (!openWater(x, z, SQUID_ROOM, 6, 2)) continue;
            if (Math.hypot(x - whale.x, z - whale.z) < minFromWhale * k) continue;
            if (squids.some((other) => other !== squid && Math.hypot(x - other.x, z - other.z) < SQUID_APART * k)) continue;
            squid.x = x;
            squid.z = z;
            return;
        }
        squid.x = squid.z = 0; // the middle is always open
    }
    for (let i = 0; i < SQUID_COUNT; i++) {
        const model = createSquid(i + 1);
        scene.add(model.group);
        const squid = { model, x: 0, z: 0, heading: rand() * TAU, speed: 0, scale: 1, alive: true, timer: 0, phase: rand() * TAU };
        squids.push(squid); // relayout() finds it a place
    }

    // -------------------------------------------------------------------------
    // The ship comes sailing in from beyond the edge of the screen, wherever there is
    // a clear lane, some way off from the whale but not a whole screen away.
    function sendShipIn() {
        let best = Infinity;
        for (let tries = 0; tries < 40; tries++) {
            const side = Math.floor(rand() * 4);
            const x = side === 0 ? bounds.minX + 9 : side === 1 ? bounds.maxX - 9 : randomX();
            const z = side === 2 ? bounds.minZ + 9 : side === 3 ? bounds.maxZ - 9 : randomZ();
            if (!openWater(x, z, SHIP_ROOM, 8, 4)) continue; // (x, z) is where she counts as arrived
            const miss = Math.abs(Math.hypot(x - whale.x, z - whale.z) - 75);
            if (miss >= best) continue;
            best = miss;
            // far enough out to hide hull and sails (which reach up the screen from below)
            ship.x = side === 0 ? x - 28 : side === 1 ? x + 28 : x;
            ship.z = side === 2 ? z - 30 : side === 3 ? z + 42 : z;
            ship.heading = Math.atan2(x - ship.x, z - ship.z);
        }
        ship.arriving = best < Infinity;
        if (!ship.arriving) ship.x = ship.z = 0;
    }

    function refloatShip() {
        shipModel.reset();
        ship.afloat = true;
        ship.speed = SHIP_SPEED;
        ship.turn = 0;
        ship.cooldown = HARPOON_GRACE;
        sendShipIn();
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
        edgePush = 0;
        whale.boost = 0;
        whale.kx = whale.kz = 0;
        steered = false;
        setEaten(0);
    }

    // --- phase changes, called by main.js -------------------------------------
    function begin() {
        if (!ship.afloat) refloatShip();
        clearRound();
        ship.cooldown = HARPOON_GRACE; // a little grace before the first harpoon
        phase = 'hunting';
    }
    function again() {
        refloatShip();
        clearRound();
        phase = 'hunting';
    }
    function roam() {
        phase = 'roam';
    }
    function idle() {
        if (!ship.afloat) refloatShip();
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

    // The idle whale swims a figure-of-eight, as large as fits between the islands:
    // lying down on a wide screen, standing up on a tall one.
    const cruise = { x: 0, z: 0, ax: 0, az: 0, tall: false, angle: 0.2, rate: 0 };

    function cruisePoint(angle, out) {
        const one = Math.sin(angle), two = Math.sin(2 * angle);
        out.x = cruise.x + cruise.ax * (cruise.tall ? two : one);
        out.z = cruise.z + cruise.az * (cruise.tall ? one : two);
        return out;
    }

    function planCruise() {
        const w = bounds.maxX - bounds.minX, h = bounds.maxZ - bounds.minZ;
        const SAMPLES = 48;
        const p = { x: 0, z: 0 };
        let best = 0, bx = 0, bz = 0, bMid = 0;
        cruise.tall = h > w;
        cruise.x = (bounds.minX + bounds.maxX) / 2;
        for (let shift = -3; shift <= 3; shift++) {
            cruise.z = (bounds.minZ + bounds.maxZ) / 2 + shift * h * 0.03;
            for (let i = 2; i <= 9; i++) {
                for (let j = 2; j <= 9; j++) {
                    cruise.ax = (i / 24) * w;
                    cruise.az = (j / 24) * h;
                    if (cruise.ax * cruise.az <= best) continue;
                    let clear = true;
                    for (let s = 0; s < SAMPLES && clear; s++) {
                        cruisePoint((s / SAMPLES) * TAU, p);
                        clear = openWater(p.x, p.z, WHALE_ROOM, 10, 12);
                    }
                    if (!clear) continue;
                    best = cruise.ax * cruise.az;
                    bx = cruise.ax; bz = cruise.az; bMid = cruise.z;
                }
            }
        }
        cruise.ax = bx;
        cruise.az = bz;
        cruise.z = bMid;

        // an easy pace, which the ship can keep up with too
        let length = 0;
        let last = { ...cruisePoint(0, p) };
        for (let s = 1; s <= SAMPLES; s++) {
            cruisePoint((s / SAMPLES) * TAU, p);
            length += Math.hypot(p.x - last.x, p.z - last.z);
            last = { ...p };
        }
        cruise.rate = (TAU * 4.5) / Math.max(length, 60);
    }

    function autopilot(dt) {
        cruise.angle = (cruise.angle + cruise.rate * dt) % TAU;
        cruisePoint(cruise.angle, pilot);
        pilot.x -= whale.x;
        pilot.z -= whale.z;
        pilot.throttle = clamp(Math.hypot(pilot.x, pilot.z) / 22, 0.12, 1);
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

        // near the edge of the screen the outward part of the stroke fades away
        if (throttle > 0.02) {
            const before = Math.hypot(ix, iz) || 1;
            const kx = clamp(1 - (ix < 0 ? whale.x - bounds.minX : bounds.maxX - whale.x) / EDGE_BAND, 0, 1);
            const kz = clamp(1 - (iz < 0 ? whale.z - bounds.minZ : bounds.maxZ - whale.z) / EDGE_BAND, 0, 1);
            const lost = Math.max(Math.abs(ix) * kx, Math.abs(iz) * kz) / before;
            ix *= 1 - kx;
            iz *= 1 - kz;
            throttle *= Math.hypot(ix, iz) / before;
            // only remark on it if he really insists
            edgePush = lost > 0.6 ? edgePush + dt : 0;
            if (edgePush > 1.2 && edgeCooldown <= 0 && phase !== 'ambient') {
                edgeCooldown = 30;
                emitEvent('edge');
            }
        } else {
            edgePush = 0;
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
        if (whale.boost > 0) target = Math.max(target, WHALE_SPEED) * 1.3;
        whale.speed += (target - whale.speed) * ease(2.6, dt);
        whale.turn += (turned - whale.turn) * ease(6, dt);
        whale.x += (Math.sin(whale.heading) * whale.speed + whale.kx) * dt;
        whale.z += (Math.cos(whale.heading) * whale.speed + whale.kz) * dt;
        const fade = 1 - ease(3, dt);
        whale.kx *= fade;
        whale.kz *= fade;

        // islands are solid
        for (const island of islands) {
            const { x, z, d } = fromIsland(island, whale.x, whale.z, WHALE_ROOM);
            const short = island.radius + WHALE_ROOM.shore - d;
            if (short > 0) {
                whale.x += x * short;
                whale.z += z * short;
                graze(x, z, dt);
            }
        }

        // so is the edge of the screen, in case he is carried to it (startled, or shoved)
        const x = clamp(whale.x, bounds.minX, bounds.maxX), z = clamp(whale.z, bounds.minZ, bounds.maxZ);
        if (x !== whale.x) graze(Math.sign(x - whale.x), 0, dt);
        if (z !== whale.z) graze(0, Math.sign(z - whale.z), dt);
        whale.x = clamp(whale.x, bounds.minX, bounds.maxX);
        whale.z = clamp(whale.z, bounds.minZ, bounds.maxZ);
    }

    // --- the ship ----------------------------------------------------------------
    const course = { x: 0, z: 0 };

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
        const hold = steered ? SHIP_HOLD : SHIP_HOLD_IDLE;
        let pace = 1;
        let circling = clamp((hold + 10 - d) / 12, 0, 1);
        if (phase === 'ambient') {
            // Nobody is playing: she ambles round the whale's own figure-of-eight, a quarter
            // of the way ahead of him, which keeps the two well apart all the way round.
            cruisePoint(cruise.angle + TAU / 4 + 0.15, course);
            vx = course.x - ship.x;
            vz = course.z - ship.z;
            const left = Math.hypot(vx, vz) || 1;
            vx /= left;
            vz /= left;
            pace = clamp(left / 16, 0.3, 1);
            const shy = clamp((40 - d) / 15, 0, 1) * 1.5; // she may have to cross his path to get there
            sx = vx + ((ship.x - whale.x) / d) * shy;
            sz = vz + ((ship.z - whale.z) / d) * shy;
            circling = 0;
        }
        if (circling > 0) {
            const way = Math.cos(ship.heading) * vx - Math.sin(ship.heading) * vz > 0 ? 1 : -1;
            const away = clamp((hold - d) / 8, 0, 1) * 2.5;
            sx = sx * (1 - circling) - vz * way * circling - vx * away;
            sz = sz * (1 - circling) + vx * way * circling - vz * away;
        }

        // steer around islands: push away from them and slide along the shore
        for (const island of islands) {
            const { x: nx, z: nz, d: di } = fromIsland(island, ship.x, ship.z, SHIP_ROOM);
            const k = clamp((island.radius + SHIP_ROOM.shore + 14 - di) / 12, 0, 1);
            if (k > 0) {
                // there is no way round behind an island, so above or below one she
                // always slides towards the middle of the screen
                const side = Math.abs(nz) > 0.4 ? Math.sign(nz * island.x) : nx * vz - nz * vx > 0 ? 1 : -1;
                const inTheWay = clamp(0.5 - (vx * nx + vz * nz), 0, 1) * 1.8;
                sx += (nx * 1.6 - nz * side * inTheWay) * k;
                sz += (nz * 1.6 + nx * side * inTheWay) * k;
            }
        }
        // ... and stay on the screen
        sx += 2 * (clamp((bounds.minX + 18 - ship.x) / 14, 0, 1) - clamp((ship.x - bounds.maxX + 18) / 14, 0, 1));
        sz += 2 * (clamp((bounds.minZ + 18 - ship.z) / 14, 0, 1) - clamp((ship.z - bounds.maxZ + 18) / 14, 0, 1));

        // just arriving from beyond the edge: straight in
        if (ship.arriving) {
            sx = Math.sin(ship.heading);
            sz = Math.cos(ship.heading);
            if (onScreen(ship.x, ship.z, 6)) ship.arriving = false;
        }

        const diff = wrap(Math.atan2(sx, sz) - ship.heading);
        const maxTurn = SHIP_TURN * dt;
        const turned = clamp(diff, -maxTurn, maxTurn);
        ship.heading = wrap(ship.heading + turned);
        ship.turn += ((maxTurn > 0 ? turned / maxTurn : 0) - ship.turn) * ease(2, dt);

        const target = SHIP_SPEED * (0.35 + 0.65 * Math.max(0, Math.cos(diff))) * (ship.arriving ? 1 : pace * (1 - 0.6 * circling));
        ship.speed += (target - ship.speed) * ease(0.9, dt);
        ship.x += Math.sin(ship.heading) * ship.speed * dt;
        ship.z += Math.cos(ship.heading) * ship.speed * dt;

        if (!ship.arriving) pullInside(ship, SHIP_ROOM);

        // harpoons
        if (steered) ship.cooldown -= dt; // nobody throws while the opening card is being read
        if (phase === 'hunting' && ship.cooldown <= 0 && !ship.arriving && d < HARPOON_RANGE && clearShot()) {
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
        const lead = HARPOON_FLIGHT * (0.3 + 0.6 * rand());
        h.tx = whale.x + Math.sin(whale.heading) * whale.speed * lead;
        h.tz = whale.z + Math.cos(whale.heading) * whale.speed * lead;
        h.tx = clamp(h.tx, bounds.minX, bounds.maxX);
        h.tz = clamp(h.tz, bounds.minZ, bounds.maxZ);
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
        } else if (phase === 'hunting' && bumpCooldown <= 0 && whale.boost <= 0) {
            bumpCooldown = 4;
            emitEvent('bump', GOAL - eaten);
        }
    }

    // --- squid -------------------------------------------------------------------------
    const squidMayGo = (x, z) => openWater(x, z, SQUID_ROOM, 4);

    function moveSquid(dt, t) {
        const hx = whale.x + Math.sin(whale.heading) * WHALE_HEAD;
        const hz = whale.z + Math.cos(whale.heading) * WHALE_HEAD;
        const hungry = phase === 'hunting' || phase === 'powered' || phase === 'roam';

        for (const squid of squids) {
            squid.timer += dt;
            if (!squid.alive) {
                squid.scale = Math.max(0, 1 - squid.timer / 0.22);
                if (squid.timer > 5) {
                    findSquidSpot(squid, 55);
                    squid.alive = true;
                    squid.timer = 0;
                    squid.scale = 0;
                }
            } else {
                squid.scale = Math.min(1, squid.scale + dt * 1.6);
                const dx = squid.x - whale.x, dz = squid.z - whale.z;
                const dw = Math.hypot(dx, dz);
                let target = 0.9;
                if (hungry && dw < 12) {
                    // dart away from the whale, though never fast enough to escape
                    const away = Math.atan2(dx, dz);
                    squid.heading = wrap(squid.heading + clamp(wrap(away - squid.heading), -3 * dt, 3 * dt));
                    target = SQUID_FLEE;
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

                if (hungry && (Math.hypot(squid.x - hx, squid.z - hz) < 4 || dw < 3.4)) {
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
            g.scale.setScalar(SQUID_SCALE * Math.max(0.01, squid.scale));
            squid.model.update(dt, t);
        }
    }

    // --- the window has changed shape ----------------------------------------------------
    // Called by main.js after every world.layout(), and once before the first frame.
    let laidOut = '';
    function relayout() {
        const shape = [bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ].join();
        if (shape === laidOut) return;
        const first = laidOut === '';
        laidOut = shape;
        planCruise();

        if (first) cruisePoint(cruise.angle, whale);
        pullInside(whale, WHALE_ROOM);

        // a sinking ship is left in peace
        if (first) {
            for (let tries = 0; tries < 200; tries++) {
                ship.x = randomX();
                ship.z = randomZ();
                if (openWater(ship.x, ship.z, SHIP_ROOM, 14, 4) && Math.hypot(ship.x - whale.x, ship.z - whale.z) > SHIP_HOLD_IDLE) break;
            }
            ship.heading = rand() * TAU;
        }
        if (ship.afloat) {
            if (ship.arriving && !first) sendShipIn();
            else pullInside(ship, SHIP_ROOM);
        }

        for (const squid of squids) {
            if (first || !squidMayGo(squid.x, squid.z)) {
                findSquidSpot(squid, 40);
                squid.scale = first ? 1 : 0; // fades in at its new place
            }
        }
        for (const h of harpoons) {
            h.tx = clamp(h.tx, bounds.minX, bounds.maxX);
            h.tz = clamp(h.tz, bounds.minZ, bounds.maxZ);
        }
    }

    // --- one frame ---------------------------------------------------------------------
    function update(dt, t, input) {
        bumpCooldown -= dt;
        edgeCooldown -= dt;

        const steering = phase === 'ambient' ? autopilot(dt) : phase === 'won' ? ADRIFT : input;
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
        relayout,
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
            whaleFits: (x, z) => openWater(x, z, WHALE_ROOM),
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
