// The sea behind the website, and the game that hides in it.
//
// There is one scene and one fixed view of it. While the page is showing, that
// view is the page's background (drawn at a gentle 30 frames a second, with the
// whale idling about on its own). Clicking the whale button hides the page
// content and hands the whale to the visitor; the picture itself does not move.
// Once the ship is sunk a quote rises, and the page comes back by itself.

import * as THREE from 'three';
import { createWorld, VIEW } from './world.js';
import { createPlay, GOAL } from './play.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';

const CAMERA_DISTANCE = 420; // how far back the camera stands; it only has to clear the tallest peak
const QUOTE_FADE = 1.2;      // seconds the closing quote takes to fade before the page returns

export function startGame({ canvas, button, enterNow = false }) {
    const stillness = matchMedia('(prefers-reduced-motion: reduce)');

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.shadowMap.enabled = true;

    const world = createWorld();

    // An orthographic camera: a tilted map, with no perspective. Everything
    // keeps its size wherever it is, and the view is an exact rectangle of sea.
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, CAMERA_DISTANCE * 2.2);
    const eye = new THREE.Vector3(0, Math.sin(VIEW.elevation), Math.cos(VIEW.elevation)).multiplyScalar(CAMERA_DISTANCE);
    camera.position.copy(eye);
    camera.lookAt(0, 0, 0);

    let playing = false;
    let t = 0;               // world time
    let dirty = true;        // reduced motion: redraw the still background only when needed
    let quality = 2;         // 2 = full, 1 = lower resolution, 0 = no shadows either
    let slowFor = 0;
    let shake = 0;
    let leaving = 0;         // counts down while the closing quote fades; then the page returns
    const wreck = new THREE.Vector3();

    const hud = createHud({ goal: GOAL, onExit: () => exit() });

    const play = createPlay(world, {
        count: (n) => hud.setCount(n),
        ram: () => { shake = 1; },
        won: () => {
            // where the ship went down, on screen (-1 is the foot of the screen, 1 the top):
            // low down, the quote hovers higher, clear of what happens at the wreck
            camera.updateMatrixWorld();
            wreck.set(play.ship.x, 0, play.ship.z).project(camera);
            hud.showFinale(true, wreck.y < -0.3);
        },
        // the last of the ending has played out
        over: () => {
            hud.showFinale(false);
            leaving = QUOTE_FADE;
        },
        near: (island) => hud.showIsland(island),
    });

    const input = createInput(canvas, camera, play.whale);

    // --- size + quality ---------------------------------------------------------------------
    function resize() {
        const width = window.innerWidth, height = window.innerHeight;
        const cap = quality === 2 ? (playing ? 2 : 1.5) : quality === 1 ? 1.25 : 1;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
        renderer.setSize(width, height, false);

        // lay the islands out for this shape of window, and frame exactly that
        world.layout(width / height);
        camera.left = -world.view.width / 2;
        camera.right = world.view.width / 2;
        camera.top = world.view.height / 2;
        camera.bottom = -world.view.height / 2;
        camera.updateProjectionMatrix();
        play.relayout();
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
        world.update(dt, t);
        if (leaving > 0) {
            leaving -= dt;
            if (leaving <= 0) exit();
        }

        // the only camera movement in the game: a shudder when the ship is rammed
        shake = Math.max(0, shake - dt * 1.4);
        const k = shake * shake;
        camera.position.set(eye.x + k * 1.8 * Math.sin(t * 61), eye.y + k * 1.2 * Math.sin(t * 47), eye.z);
    }

    function draw() {
        renderer.render(world.scene, camera);
    }

    let last = performance.now();
    let ready = false;
    function frame(now) {
        requestAnimationFrame(frame);
        const elapsed = (now - last) / 1000;
        if (!playing) {
            if (elapsed < 1 / 31) return; // the background only needs ~30 frames a second
            if (stillness.matches && !dirty) {
                last = now; // reduced motion: a still sea behind the page
                return;
            }
        }
        last = now;
        watchFrameRate(elapsed);
        step(Math.min(elapsed, 0.1));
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
        document.body.classList.add('is-playing');
        play.begin();
        hud.show();
        input.enable(true);
        resize();
    }

    function exit() {
        if (!playing) return;
        playing = false;
        leaving = 0;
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

    const game = { enter, exit, step, draw, play, hud, world, camera, get time() { return t; } };
    // development only: script the game from the URL (see game/dev/debug.js)
    game.scripted = new URLSearchParams(location.search).has('debug')
        ? import('./dev/debug.js').then((dev) => dev.run(game))
        : Promise.resolve();
    return game;
}
