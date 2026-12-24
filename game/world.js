// The world: one sea, a handful of islands, and what each island has to say.
//
// To add an island: build it in game/islands/<name>.js (see game/README.md),
// import it here, and add an entry to ISLANDS with a position and a card.

import * as THREE from 'three';
import { createLights, createWater, HAZE_COLOR } from './lib/stage.js';
import { create as createNotreDame } from './islands/notre-dame.js';
import { create as createStanford } from './islands/stanford.js';
import { create as createAlps } from './islands/alps.js';
import { create as createUci } from './islands/uci.js';

// The whole world is seen from one fixed point: an orthographic camera looking
// north (towards -Z) and down at VIEW.elevation. However wide or tall the window
// is, the picture covers VIEW.area square units, so things keep roughly the same
// size on screen and only the shape of the sea changes.
export const VIEW = {
    elevation: 45 * Math.PI / 180,
    area: 42000,
    top: 16,        // clear space above the northern islands, in screen units (room for the HUD)
    bottom: 7,      // ... and below the southern ones
    side: 5,
};

// North is -Z (the top of the screen), east is +X. Each island lives in one corner
// of the picture: the past along the top, the present along the bottom. `height`
// is how tall the model stands, so that the northern ones can be placed with
// their tops still in view.
export const ISLANDS = [
    {
        id: 'notre-dame',
        create: createNotreDame,
        corner: 'nw',
        height: 19,
        card: {
            kicker: '2016 – 2020',
            title: 'University of Notre Dame',
            body: 'Where it all started. I went to Notre Dame for my B.S. in Physics and the Program of Liberal Studies, which is a great-books focused humanities major. I started building neural networks for particle physics here in 2018. My first neural network was written in theano!',
        },
    },
    {
        id: 'uci',
        create: createUci,
        corner: 'ne',
        height: 16,
        card: {
            kicker: '2020 – 2026',
            title: 'University of California, Irvine',
            body: 'I did my Ph.D. at UC Irvine. My thesis focused on unfolding, or removing distortions from particle physics data. I built new unfolding methods based on generative models, and used AI unfolding to produce the highest dimensional cross section measurement in particle physics history.',
        },
    },
    {
        id: 'stanford',
        create: createStanford,
        corner: 'sw',
        height: 24,
        card: {
            kicker: '2026 – present',
            title: 'Stanford University & SLAC',
            body: "I'm currently a Research Associate in AI for Fundamental Physics at Stanford and SLAC. I build foundation models for particle and nuclear physics data, as part of the DOE Genesis Mission.",
        },
    },
    {
        id: 'alps',
        create: createAlps,
        corner: 'se',
        height: 33,
        card: {
            kicker: 'Off the clock',
            title: 'The Alps',
            body: 'I’m based at CERN in Geneva, so on winter weekends you can find me snowboarding in the Alps. Some of my all-time favorite snowboarding lines:',
            list: [
                'Col des Mines — Verbier, Switzerland',
                'Mont Valon Red — Méribel, France',
                'Glades below Checrouit — Courmayeur, Italy',
                'Right from the top of Eigernordwand — Grindelwald, Switzerland',
            ],
        },
    },
];

export function createWorld() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(HAZE_COLOR);

    const lights = createLights(scene);
    const water = createWater({ size: 480 });
    scene.add(water.group);

    const islands = ISLANDS.map((spec) => {
        const model = spec.create();
        scene.add(model.group);
        return { ...spec, model, radius: model.radius, x: 0, z: 0 };
    });

    // What the camera sees (in world units on the screen), and the open water
    // inside it that the whale may use. Both change when the window does.
    const view = { width: 0, height: 0 };
    const bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

    // Fit the world to a window of the given aspect ratio (width / height).
    function layout(aspect) {
        const a = Math.min(3.2, Math.max(0.42, aspect));
        const H = Math.sqrt(VIEW.area / a), W = H * a;
        const sin = Math.sin(VIEW.elevation), cot = Math.cos(VIEW.elevation) / sin;
        view.width = W;
        view.height = H;

        // the strip of sea that is on screen runs from zTop (far) to zBottom (near)
        const zTop = -H / 2 / sin, zBottom = H / 2 / sin;
        bounds.minX = -W / 2 + 7;
        bounds.maxX = W / 2 - 7;
        bounds.minZ = zTop + 12;
        bounds.maxZ = zBottom - 8;

        // On tall, narrow screens two islands do not fit side by side, so the
        // western pair slides towards the middle, clear of the eastern pair.
        const stagger = Math.min(1, Math.max(0, (1.15 - a) / 0.55));
        const byCorner = {};
        for (const island of islands) byCorner[island.corner] = island;

        for (const island of islands) {
            const north = island.corner[0] === 'n', west = island.corner[1] === 'w';
            const r = island.radius;
            island.x = (W / 2 - r - VIEW.side) * (west ? -1 : 1);
            if (north) {
                // far enough down that both the back shore and the rooftops are in view
                island.z = zTop + VIEW.top / sin + Math.max(r, island.height * cot);
                const neighbour = byCorner.ne;
                if (west && neighbour) island.z += stagger * (neighbour.radius * 2 + 6);
            } else {
                island.z = zBottom - VIEW.bottom / sin - r;
                const neighbour = byCorner.se;
                if (west && neighbour) island.z -= stagger * (neighbour.radius * 2 + 6);
            }
            island.model.group.position.set(island.x, 0, island.z);
        }

        lights.cover(Math.hypot(W / 2, zBottom) + 12);
    }
    layout(16 / 10);

    function update(dt, t) {
        water.update(t, 0, 0);
        for (const island of islands) island.model.update(dt, t);
    }

    return { scene, lights, water, islands, view, bounds, layout, update };
}
