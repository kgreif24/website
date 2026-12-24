// The sea behind the website, and the game that hides in it.
//
// Two modes share one scene:
//   ambient  the page is showing; the sea is its background, seen from high up,
//            drawn at a gentle 30 frames a second
//   playing  the page content is hidden and the camera follows the whale

import * as THREE from 'three';
import { createWorld } from './world.js';
import { createPlay, GOAL } from './play.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';

const DEG = Math.PI / 180;
const AMBIENT = { x: 0, z: 10, el: 60 * DEG, dist: 180 };
const PLAY = { el: 40 * DEG, dist: 92, ahead: 6 };

const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export function startGame({ canvas, button, enterNow = false }) {
    const stillness = matchMedia('(prefers-reduced-motion: reduce)');

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.shadowMap.enabled = true;

    const world = createWorld();
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1200);

    let playing = false;
    let settle = 10;         // seconds since the last mode change
    let t = 0;               // world time
    let dirty = true;        // ambient + reduced motion: redraw only when needed
    let quality = 2;         // 2 = full, 1 = lower resolution, 0 = no shadows either
    let slowFor = 0;
    let shake = 0;

    const hud = createHud({
        goal: GOAL,
        onExit: () => exit(),
        onStart: () => hud.showIntro(false),
        onAgain: () => {
            play.again();
            hud.showEnding(false);
            hud.setPhase('hunting');
        },
        onRoam: () => {
            play.roam();
            hud.showEnding(false);
            hud.setPhase('roam');
        },
    });

    const play = createPlay(world, {
        count: (n) => hud.setCount(n),
        eat: (n) => {
            if (n < GOAL) hud.say(n === 1 ? 'One squid down. Two to go.' : 'Two. One more.');
        },
        powered: () => {
            hud.setPhase('powered');
            hud.say('Three squid! Now go and sink the Pequod.', 4.5);
        },
        harpooned: (lost) => hud.say(lost ? 'Harpooned! A squid’s worth of strength slips away.' : 'Harpooned! It only stings.'),
        bump: (more) => hud.say(`Not yet. ${more === 1 ? 'One more squid' : `${more} more squid`} first.`),
        edge: () => hud.say('Here be dragons. Best turn back.'),
        ram: () => {
            shake = 1;
            hud.setPhase('sinking');
        },
        won: () => {
            hud.setPhase('won');
            hud.showEnding(true);
        },
        near: (island) => hud.showIsland(island),
    });

    const input = createInput(canvas, camera, play.whale);

    // --- camera: eases between "high above the middle of the map" and "following the whale"
    const rig = { x: AMBIENT.x, z: AMBIENT.z, el: AMBIENT.el, dist: AMBIENT.dist };

    function playDistance() {
        // pull back on tall, narrow screens so there is still some sea either side
        return PLAY.dist * (camera.aspect < 1.25 ? Math.pow(1.25 / camera.aspect, 0.45) : 1);
    }

    function moveCamera(dt) {
        let gx = AMBIENT.x, gz = AMBIENT.z, gel = AMBIENT.el, gdist = AMBIENT.dist;
        if (playing) {
            const w = play.whale;
            const lead = PLAY.ahead * Math.min(1, w.speed / 12);
            gx = w.x + Math.sin(w.heading) * lead;
            gz = w.z + Math.cos(w.heading) * lead - 4;
            gel = PLAY.el;
            gdist = playDistance();
        }
        settle += dt;
        const snap = dt === 0 && settle > 9 ? 1 : 0; // first frame: start in place
        const follow = snap || ease(1.3 + 2.7 * Math.min(1, settle / 2.5), dt);
        const swing = snap || ease(1.7, dt);
        rig.x += (gx - rig.x) * follow;
        rig.z += (gz - rig.z) * follow;
        rig.el += (gel - rig.el) * swing;
        rig.dist += (gdist - rig.dist) * swing;

        shake = Math.max(0, shake - dt * 1.4);
        const jx = shake * shake * 1.6 * Math.sin(t * 61), jy = shake * shake * 1.1 * Math.sin(t * 47);

        camera.position.set(rig.x + jx, rig.dist * Math.sin(rig.el) + jy, rig.z + rig.dist * Math.cos(rig.el));
        camera.lookAt(rig.x + jx, 0, rig.z);
    }

    // --- size + quality ---------------------------------------------------------------------
    function resize() {
        const width = window.innerWidth, height = window.innerHeight;
        const cap = quality === 2 ? (playing ? 2 : 1.5) : quality === 1 ? 1.25 : 1;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        dirty = true;
    }
    window.addEventListener('resize', resize);
    stillness.addEventListener('change', () => { dirty = true; });

    function watchFrameRate(dt) {
        // If the device cannot keep up while playing, trade sharpness, then shadows, for speed.
        if (!playing || quality === 0) return;
        slowFor = dt > 1 / 28 ? slowFor + dt : Math.max(0, slowFor - dt * 2);
        if (slowFor > 2.5) {
            slowFor = 0;
            quality -= 1;
            if (quality === 0) {
                world.lights.sun.castShadow = false;
                renderer.shadowMap.enabled = false;
                world.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
            }
            resize();
        }
    }

    // --- one step of the world, and one picture of it --------------------------------------------
    function step(dt) {
        t += dt;
        play.update(dt, t, input.read());
        if (playing && input.touched) hud.showIntro(false);
        moveCamera(dt);
        world.update(dt, t, rig.x, rig.z);
    }

    function draw() {
        if (playing) hud.drawChart(play, world.islands);
        renderer.render(world.scene, camera);
    }

    let last = performance.now();
    let ready = false;
    function frame(now) {
        requestAnimationFrame(frame);
        const elapsed = (now - last) / 1000;
        if (!playing) {
            if (elapsed < 1 / 31) return; // the background only needs ~30 frames a second
            if (stillness.matches && !dirty && settle > 4) {
                last = now; // reduced motion: a still sea behind the page
                return;
            }
        }
        last = now;
        const dt = Math.min(elapsed, 0.1);
        watchFrameRate(elapsed);
        step(dt);
        draw();
        dirty = false;
        if (!ready) {
            ready = true;
            document.body.classList.add('sea-ready');
            button.hidden = false;
        }
    }

    // --- into the game and back out ------------------------------------------------------------------
    function enter() {
        if (playing) return;
        playing = true;
        settle = 0;
        document.body.classList.add('is-playing');
        play.begin();
        hud.setPhase('hunting');
        hud.show();
        hud.showIntro(true);
        input.enable(true);
        resize();
    }

    function exit() {
        if (!playing) return;
        playing = false;
        settle = 0;
        document.body.classList.remove('is-playing');
        play.idle();
        hud.hide();
        input.enable(false);
        resize();
        button.focus({ preventScroll: true });
    }

    button.addEventListener('click', enter);
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' && playing) exit();
    });

    // --- go ------------------------------------------------------------------------------------------
    resize();
    step(0);
    requestAnimationFrame(frame);
    if (enterNow || location.hash === '#play') enter();

    const game = { enter, exit, step, draw, play, hud, world, camera, rig, get time() { return t; } };
    // development only: script the game from the URL (see game/dev/debug.js)
    game.scripted = new URLSearchParams(location.search).has('debug')
        ? import('./dev/debug.js').then((dev) => dev.run(game))
        : Promise.resolve();
    return game;
}
