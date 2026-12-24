// Steering. Two ways to swim, both relative to the screen:
//   - arrow keys / WASD: up is up the screen
//   - hold the mouse button or a finger on the water: the whale swims there
// read() returns { x, z, throttle, spout } in world terms (+x right, +z down the screen).

import * as THREE from 'three';

const KEYS = {
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
};

export function createInput(canvas, camera, whale) {
    const held = new Set();
    const out = { x: 0, z: 0, throttle: 0, spout: false };
    const point = new THREE.Vector3();
    let enabled = false;
    let pointerDown = false;
    let pointerX = 0, pointerY = 0;
    let spout = false;
    let touched = false; // has the player steered at all yet?

    function release() {
        held.clear();
        pointerDown = false;
    }

    window.addEventListener('keydown', (e) => {
        if (!enabled || e.metaKey || e.ctrlKey || e.altKey) return;
        // leave keys alone while a button (start, play again...) has the focus
        const onButton = document.activeElement && document.activeElement.tagName === 'BUTTON';
        if (KEYS[e.code]) {
            held.add(KEYS[e.code]);
            touched = true;
            e.preventDefault();
        } else if (e.code === 'Space' && !onButton) {
            if (!e.repeat) spout = true;
            e.preventDefault();
        }
    });
    window.addEventListener('keyup', (e) => {
        if (KEYS[e.code]) held.delete(KEYS[e.code]);
    });
    window.addEventListener('blur', release);

    const track = (e) => {
        pointerX = e.clientX;
        pointerY = e.clientY;
    };
    canvas.addEventListener('pointerdown', (e) => {
        if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
        pointerDown = true;
        touched = true;
        track(e);
        canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => {
        if (pointerDown) track(e);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(type, () => { pointerDown = false; });
    }

    // where on the sea is the pointer?
    function pointOnSea() {
        const rect = canvas.getBoundingClientRect();
        point.set(
            ((pointerX - rect.left) / rect.width) * 2 - 1,
            -((pointerY - rect.top) / rect.height) * 2 + 1,
            0.5,
        ).unproject(camera).sub(camera.position);
        if (point.y >= -1e-4) return false; // pointing at the sky
        const k = -camera.position.y / point.y;
        point.multiplyScalar(k).add(camera.position);
        return true;
    }

    function read() {
        out.spout = spout;
        spout = false;
        const kx = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
        const kz = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0);
        if (kx || kz) {
            out.x = kx;
            out.z = kz;
            out.throttle = 1;
        } else if (pointerDown && pointOnSea()) {
            out.x = point.x - whale.x;
            out.z = point.z - whale.z;
            const d = Math.hypot(out.x, out.z);
            out.throttle = d < 2.5 ? 0 : Math.min(1, Math.max(0.3, d / 22));
        } else {
            out.throttle = 0;
        }
        return out;
    }

    return {
        read,
        enable(on) {
            enabled = on;
            touched = false;
            release();
        },
        get touched() { return touched; },
    };
}
