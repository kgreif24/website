// Development only: script the game from the URL, for testing and screenshots.
// Loaded only when the page URL has a ?debug= parameter.
//
//   index.html?debug=play,skip:4,tp:-40:10,eat:3,skip:2
//
// The middle of the screen is (0, 0), +X is right and +Z is down the screen. How far
// the sea reaches depends on the shape of the window: `map` prints it.
//
// Commands, comma separated, run in order once the game has started:
//   play            enter the game            exit        leave it
//   start           dismiss the opening card
//   skip:S          simulate S seconds
//   tp:X:Z[:DEG]    put the whale at (X, Z), optionally heading DEG degrees
//   ship:X:Z        put the ship at (X, Z)
//   eat:N           set the number of squid eaten
//   harpoon         make the ship throw one
//   go:DX:DZ:S      swim in screen direction (DX, DZ) for S seconds
//   win             jump straight to the ending card
//   again / roam    the two buttons on the ending card
//   nowater         hide the sea, to inspect things
//   squid:X:Z       move a living squid to (X, Z)
//   log[:LABEL]     print the state of the game to the console
//   map             print the open water and where the islands are
//   layout:ASPECT   lay the world out for another window shape (width / height)
//   ring:ID         print how high an island stands and how far it reaches
//   soak:MIN[:X:Z]  simulate MIN minutes with the whale parked at (X, Z), or left on
//                   its own, and print how the ship behaved
//   sweep:N         park the whale at N random spots for a minute each; print how long
//                   the ship took to come within range, and where she never did
//   shove:N         swim hard in N random directions, 6 s each, from random spots; print
//                   whether whale, ship or squid ever got somewhere they should not
//   bot:N[:SKILL]   play N whole rounds and print how long they took; SKILL 1 swims
//                   flat out, lower values swim slower

import { Box3 } from 'three';

export function run(game) {
    const script = new URLSearchParams(location.search).get('debug') || '';

    // show the result immediately, without the usual fades
    const hurry = document.createElement('style');
    hurry.textContent = '*, *::before, *::after { transition: none !important; animation-duration: 0s !important; }';
    document.head.appendChild(hurry);
    void document.body.offsetWidth; // apply that before anything changes state
    document.body.classList.add('sea-ready');
    document.getElementById('whale-button').hidden = false;

    // The scenery is the slow part, so while skipping ahead only the last step moves it.
    // `each` is called after every step and may return true to stop early.
    const STEP = 1 / 30;
    const simulate = (seconds, each) => {
        const scenery = game.world.update;
        const steps = Math.ceil(seconds / STEP - 1e-6);
        game.world.update = () => {};
        let i = 1;
        for (; i < steps; i++) {
            game.step(STEP);
            if (each && each(i * STEP)) break;
        }
        game.world.update = scenery;
        if (steps > 0) game.step(STEP);
        return i * STEP;
    };
    let held = null;
    const realUpdate = game.play.update;
    game.play.update = (dt, t, input) => realUpdate(dt, t, held || input);

    const { whale, ship, squids } = game.play;
    const r1 = (v) => Math.round(v * 10) / 10;
    const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const print = (label, data) => console.log(`${label} ${JSON.stringify(data)}`);
    // how far outside the nearest island something is, in units (negative = aground)
    const shore = (a) => Math.min(...game.world.islands.map((island) => apart(a, island) - island.radius));

    // how far inside the edge of the open water (negative = outside)
    const { bounds } = game.world;
    const edge = (a) => Math.min(a.x - bounds.minX, bounds.maxX - a.x, a.z - bounds.minZ, bounds.maxZ - a.z);
    const spot = () => {
        for (;;) {
            const p = { x: bounds.minX + Math.random() * (bounds.maxX - bounds.minX), z: bounds.minZ + Math.random() * (bounds.maxZ - bounds.minZ) };
            if (game.play.debug.whaleFits(p.x, p.z)) return p;
        }
    };

    const events = [];
    game.play.debug.listen((name, ...args) => events.push([name, ...args.map((a) => (a && a.id) || a)].join(' ')));

    function soak(minutes, x, z) {
        const parked = Number.isFinite(x);
        const out = { inRangeAt: null, inRange: 0, closest: 1e9, shipShore: 1e9, whaleShore: 1e9, shipEdge: 1e9, whaleEdge: 1e9, longestStuck: 0, squidShore: 1e9, squidEdge: 1e9, bad: 0 };
        const from = events.length;
        let mark = { x: ship.x, z: ship.z }, stuck = 0, n = 0;
        simulate(minutes * 60, (time) => {
            if (parked) { whale.x = x; whale.z = z; whale.speed = 0; }
            const d = apart(ship, whale);
            n++;
            if (d < 38) { out.inRange++; out.inRangeAt ??= r1(time); }
            // stuck = far from the whale, and not getting anywhere
            if (d > 52 && apart(ship, mark) < 6) stuck += STEP;
            else { stuck = 0; mark = { x: ship.x, z: ship.z }; }
            out.longestStuck = Math.max(out.longestStuck, stuck);
            out.closest = Math.min(out.closest, d);
            out.shipShore = Math.min(out.shipShore, shore(ship));
            out.whaleShore = Math.min(out.whaleShore, shore(whale));
            if (!ship.arriving) out.shipEdge = Math.min(out.shipEdge, edge(ship));
            out.whaleEdge = Math.min(out.whaleEdge, edge(whale));
            for (const squid of squids) {
                out.squidShore = Math.min(out.squidShore, shore(squid));
                out.squidEdge = Math.min(out.squidEdge, edge(squid));
            }
            if (![whale.x, whale.z, whale.heading, ship.x, ship.z, ship.heading, ship.speed].every(Number.isFinite)) out.bad++;
        });
        out.inRange = r1((100 * out.inRange) / n);
        for (const key in out) if (out[key] !== null) out[key] = r1(out[key]);
        const count = (name) => events.slice(from).filter((e) => e.startsWith(name)).length;
        print(`soak ${parked ? `${x},${z}` : game.play.phase}`, { ...out, throws: count('throw'), hits: count('harpooned'), bumps: count('bump') });
    }

    // swim for something as a person would, going round an island that is in the way
    function steerFor(goal) {
        const dx = goal.x - whale.x, dz = goal.z - whale.z;
        const dd = dx * dx + dz * dz || 1;
        held.x = dx;
        held.z = dz;
        for (const island of game.world.islands) {
            const k = Math.min(1, Math.max(0, ((island.x - whale.x) * dx + (island.z - whale.z) * dz) / dd));
            if (Math.hypot(whale.x + dx * k - island.x, whale.z + dz * k - island.z) > island.radius + 3) continue;
            if (Math.abs(whale.z - island.z) < island.radius * 0.7) continue; // already beside it
            held.x = island.x - Math.sign(island.x) * (island.radius + 9) - whale.x;
            held.z = island.z - whale.z;
        }
    }

    function sweep(count) {
        const times = [], never = [];
        for (let i = 0; i < count; i++) {
            const p = spot();
            const from = { x: r1(ship.x), z: r1(ship.z) };
            let hit = 0;
            simulate(60, (time) => {
                Object.assign(whale, p, { speed: 0 });
                if (apart(ship, whale) < 38) hit = time;
                return hit > 0;
            });
            if (hit) times.push(hit);
            else never.push([r1(p.x), r1(p.z), from.x, from.z, r1(ship.x), r1(ship.z)].join(' '));
        }
        times.sort((a, b) => a - b);
        print('sweep', { reached: times.length, median: r1(times[times.length >> 1] || 0), slowest: r1(times[times.length - 1] || 0), never });
    }

    function shove(count) {
        const out = { whaleShore: 1e9, whaleEdge: 1e9, shipShore: 1e9, shipEdge: 1e9, squidShore: 1e9, squidEdge: 1e9, stopped: 0, nook: 0 };
        for (let i = 0; i < count; i++) {
            Object.assign(whale, spot(), { speed: 0 });
            const a = Math.random() * Math.PI * 2;
            held = { x: Math.sin(a), z: Math.cos(a), throttle: 1, spout: false };
            simulate(6, () => {
                for (const [name, thing] of [['whale', whale], ['ship', ship], ...squids.map((s) => ['squid', s])]) {
                    out[`${name}Shore`] = Math.min(out[`${name}Shore`], shore(thing));
                    if (!thing.arriving) out[`${name}Edge`] = Math.min(out[`${name}Edge`], edge(thing));
                }
            });
            if (whale.speed < 1) out.stopped++;
            // can he always swim back to the middle?
            simulate(25, () => {
                if (game.play.phase === 'won') document.querySelectorAll('.hud-ending .hud-button')[1].click();
                steerFor({ x: 0, z: 0 });
                return Math.hypot(whale.x, whale.z) < 12;
            });
            if (Math.hypot(whale.x, whale.z) > 14) { out.nook++; print('nook', { phase: game.play.phase, whale, ship }); }
            held = null;
        }
        for (const key in out) out[key] = r1(out[key]);
        print('shove', out);
    }

    function bot(rounds, skill = 1) {
        const all = [];
        for (let i = 0; i < rounds; i++) {
            if (game.play.phase === 'won') document.querySelector('.hud-ending .hud-button').click();
            const from = events.length;
            let fed = 0;
            held = { x: 0, z: 0, throttle: skill, spout: false };
            const total = simulate(900, (time) => {
                const { phase } = game.play;
                if (phase === 'won') return true;
                if (phase === 'powered' && !fed) fed = time;
                let goal = ship;
                if (phase === 'hunting') goal = squids.filter((s) => s.alive).sort((a, b) => apart(a, whale) - apart(b, whale))[0] || whale;
                steerFor(goal);
                return false;
            });
            if (game.play.phase !== 'won') { print('bot gave up', { phase: game.play.phase, whale, ship, squid: squids.map((s) => [r1(s.x), r1(s.z), s.alive]) }); break; }
            const mine = events.slice(from);
            const count = (name) => mine.filter((e) => e.startsWith(name)).length;
            all.push({ fed: Math.round(fed), total: Math.round(total), throws: count('throw'), hits: count('harpooned'), bumps: count('bump'), end: game.play.phase });
        }
        held = null;
        for (let i = 0; i < all.length; i += 6) print('bot', all.slice(i, i + 6).map((o) => Object.values(o).join('/')));
        print('bot means (fed/total/throws/hits/bumps)', ['fed', 'total', 'throws', 'hits', 'bumps'].map((k) => r1(all.reduce((a, o) => a + o[k], 0) / Math.max(1, all.length))));
    }

    for (const command of script.split(',').filter(Boolean)) {
        const [name, ...args] = command.split(':');
        const n = args.map(Number);
        if (name === 'play') game.enter();
        else if (name === 'exit') game.exit();
        else if (name === 'start') game.hud.showIntro(false);
        else if (name === 'skip') simulate(n[0]);
        else if (name === 'tp') {
            game.play.whale.x = n[0];
            game.play.whale.z = n[1];
            if (args.length > 2) game.play.whale.heading = (n[2] * Math.PI) / 180;
            game.play.whale.speed = 0;
        } else if (name === 'ship') {
            game.play.ship.x = n[0];
            game.play.ship.z = n[1];
        } else if (name === 'eat') game.play.debug.setEaten(n[0]);
        else if (name === 'harpoon') game.play.debug.throwHarpoon();
        else if (name === 'go') {
            held = { x: n[0], z: n[1], throttle: 1, spout: false };
            simulate(n[2]);
            held = null;
        } else if (name === 'again') document.querySelector('.hud-ending .hud-button').click();
        else if (name === 'roam') document.querySelectorAll('.hud-ending .hud-button')[1].click();
        else if (name === 'win') game.play.debug.win();
        else if (name === 'squid') {
            const squid = squids.find((s) => s.alive) || squids[0];
            squid.x = n[0];
            squid.z = n[1];
        } else if (name === 'soak') soak(...n);
        else if (name === 'bot') bot(...n);
        else if (name === 'sweep') sweep(n[0]);
        else if (name === 'shove') shove(n[0]);
        else if (name === 'map') {
            const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r1(v)]));
            print('map', { bounds: round(bounds), islands: game.world.islands.map((it) => `${it.id} ${r1(it.x)} ${r1(it.z)} r${it.radius}`), squid: squids.map((s) => `${r1(s.x)} ${r1(s.z)}`), whale: [r1(whale.x), r1(whale.z)] });
        } else if (name === 'layout') {
            const { view } = game.world;
            game.world.layout(n[0]);
            Object.assign(game.camera, { left: -view.width / 2, right: view.width / 2, top: view.height / 2, bottom: -view.height / 2 });
            game.camera.updateProjectionMatrix();
            game.play.relayout();
        }
        else if (name === 'ring') {
            const island = game.world.islands.find((it) => it.id === args[0]);
            const size = new Box3().setFromObject(island.model.group);
            print(args[0], { radius: island.radius, top: r1(size.max.y), width: r1(size.max.x - size.min.x), depth: r1(size.max.z - size.min.z) });
        } else if (name === 'log') {
            print(args[0] || 'state', {
                phase: game.play.phase, eaten: game.play.eaten,
                whale: [whale.x, whale.z, whale.heading, whale.speed].map(r1),
                ship: [ship.x, ship.z, ship.heading, ship.speed].map(r1), afloat: ship.afloat, arriving: ship.arriving, apart: r1(apart(ship, whale)),
                squid: squids.filter((s) => s.alive).length, first: [squids[0].x, squids[0].z].map(r1),
                harpoons: game.play.debug.harpoons.map((h) => h.state).join(' '),
                counter: document.querySelectorAll('.hud-squid .is-eaten').length,
                open: [...document.querySelectorAll('.hud-card.is-open .hud-title')].map((e) => e.textContent),
                quest: document.querySelector('.hud-quest-text').textContent,
                events: events.splice(0),
            });
        } else if (name === 'nowater') game.world.water.group.visible = false;
        else console.warn('debug: unknown command', command);
    }
    game.draw();
    window.game = game;
}
