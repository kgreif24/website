// The world: one sea, a handful of islands, and what each island has to say.
//
// To add an island: build it in game/islands/<name>.js (see game/README.md),
// import it here, and add an entry to ISLANDS with a position and a card.

import * as THREE from 'three';
import { createLights, createWater, foamRing, waveHeight, HAZE_COLOR } from './lib/stage.js';
import { create as createNotreDame } from './islands/notre-dame.js';
import { create as createStanford } from './islands/stanford.js';
import { create as createAlps } from './islands/alps.js';

// The whale is turned back at this distance from the middle of the map.
export const WORLD_RADIUS = 235;

// North is -Z (the top of the screen), east is +X.
export const ISLANDS = [
    {
        id: 'notre-dame',
        create: createNotreDame,
        x: -118, z: -38,
        chart: 'dome',
        card: {
            kicker: '2016 – 2020',
            title: 'University of Notre Dame',
            body: 'B.S. in Physics and the Program of Liberal Studies, Notre Dame’s great-books major. I started building neural networks for particle physics here in 2018.',
        },
    },
    {
        id: 'stanford',
        create: createStanford,
        x: 120, z: 14,
        chart: 'tower',
        card: {
            kicker: '2026 – present',
            title: 'Stanford University & SLAC',
            body: 'Research Associate in AI for Fundamental Physics. I build foundation models for particle and nuclear physics data, as part of the DOE Genesis Mission.',
        },
    },
    {
        id: 'alps',
        create: createAlps,
        x: 14, z: -150,
        chart: 'peak',
        card: {
            kicker: 'Off the clock',
            title: 'The Alps',
            body: 'I’m based at CERN in Geneva, which leaves the mountains dangerously close. Favorite snowboarding lines:',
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
    scene.fog = new THREE.Fog(HAZE_COLOR, 190, 520);

    const lights = createLights(scene);
    const water = createWater();
    scene.add(water.group);

    const islands = ISLANDS.map((spec) => {
        const model = spec.create();
        model.group.position.set(spec.x, 0, spec.z);
        scene.add(model.group);

        // surf where the beach meets the water
        const foam = foamRing(model.radius * 0.96, undefined, 2.6);
        foam.position.set(spec.x, 0.1, spec.z);
        scene.add(foam);

        return { ...spec, model, radius: model.radius, foam };
    });

    function update(dt, t, focusX, focusZ) {
        water.update(t, focusX, focusZ);
        lights.follow(focusX, focusZ);
        for (const island of islands) {
            island.model.update(dt, t);
            // the surf breathes in and out with the swell
            const swell = waveHeight(island.x, island.z, t);
            island.foam.scale.setScalar(1 + 0.012 * swell);
            island.foam.position.y = 0.15 + 0.5 * swell;
            island.foam.material.opacity = 0.5 + 0.12 * swell;
        }
    }

    return { scene, lights, water, islands, update };
}
