// Everything drawn on top of the sea while playing: the quest and squid
// counter, messages, island cards, the sea chart, and the opening/ending cards.
// Plain DOM, styled in game/game.css.

import { WORLD_RADIUS } from './world.js';

const SQUID_ICON = `
<svg class="hud-squid-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path class="squid-body" d="M12 2.5c3.6 2.6 5 6.6 4.2 10.5H7.8c-.8-3.9.6-7.9 4.2-10.5z"/>
    <path class="squid-arms" d="M9 13.5c-.9 3 .6 5-.6 8M12 13.5V22M15 13.5c.9 3-.6 5 .6 8"/>
    <circle class="squid-eye" cx="10.3" cy="10.6" r="1"/>
    <circle class="squid-eye" cx="13.7" cy="10.6" r="1"/>
</svg>`;

const CROSS_ICON = `
<svg class="hud-exit-cross" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3 3L13 13M13 3L3 13"/>
</svg>`;

const QUEST = {
    hunting: 'Eat three squid',
    powered: 'Now sink the Pequod',
    sinking: 'Thar she goes',
    won: 'The sea is yours',
    roam: 'The sea is yours',
};

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function createHud({ goal, onExit, onAgain, onRoam, onStart }) {
    const touch = matchMedia('(pointer: coarse)').matches;

    const root = el('div', 'game-hud');
    root.hidden = true;

    // --- quest + squid counter ------------------------------------------------
    const quest = el('div', 'hud-quest');
    const questText = el('p', 'hud-quest-text', QUEST.hunting);
    const counter = el('div', 'hud-squid');
    counter.setAttribute('role', 'img');
    counter.innerHTML = SQUID_ICON.repeat(goal);
    quest.append(questText, counter);

    // --- leave ------------------------------------------------------------------
    const exit = el('button', 'hud-exit');
    exit.type = 'button';
    exit.innerHTML = CROSS_ICON; // small screens show this instead of the words
    exit.append(el('span', 'hud-exit-text', 'Back to the site'));
    exit.addEventListener('click', onExit);

    // --- passing messages ---------------------------------------------------------
    const toast = el('p', 'hud-toast');
    toast.setAttribute('role', 'status');
    let toastTimer = 0;

    // --- sea chart ----------------------------------------------------------------
    const chart = el('canvas', 'hud-chart');
    chart.setAttribute('aria-hidden', 'true');
    const ctx = chart.getContext('2d');
    let size = 0;   // on screen, in CSS pixels (set in game.css)
    let ratio = 1;
    function sizeChart() {
        size = chart.clientWidth;
        ratio = Math.min(window.devicePixelRatio || 1, 3);
        chart.width = chart.height = Math.round(size * ratio);
    }
    window.addEventListener('resize', () => { if (!root.hidden) sizeChart(); });

    // --- island card ----------------------------------------------------------------
    const island = el('article', 'hud-card hud-island');
    island.setAttribute('aria-live', 'polite');
    const islandKicker = el('p', 'hud-kicker');
    const islandTitle = el('h2', 'hud-title');
    const islandBody = el('p', 'hud-body');
    const islandList = el('ul', 'hud-list');
    island.append(islandKicker, islandTitle, islandBody, islandList);

    // --- opening card -----------------------------------------------------------------
    const intro = el('section', 'hud-card hud-intro');
    const start = el('button', 'hud-button', 'Start swimming');
    start.type = 'button';
    start.addEventListener('click', onStart);
    intro.append(
        el('p', 'hud-kicker', 'A very short game'),
        el('h2', 'hud-title', 'The White Whale'),
        el('p', 'hud-body', 'You are the whale. Eat three squid, then sink the ship that hunts you. Mind the harpoons, and do call at the islands.'),
        el('p', 'hud-keys', touch
            ? 'Touch and hold the water where you want to swim.'
            : 'Swim with the arrow keys or WASD, or hold the mouse where you want to go. Space to spout. Esc to leave.'),
        start,
    );

    // --- ending card --------------------------------------------------------------------
    const ending = el('section', 'hud-card hud-ending');
    const again = el('button', 'hud-button', 'Play again');
    const roam = el('button', 'hud-button hud-button-quiet', 'Keep swimming');
    const leave = el('button', 'hud-button hud-button-quiet', 'Back to the site');
    for (const [button, handler] of [[again, onAgain], [roam, onRoam], [leave, onExit]]) {
        button.type = 'button';
        button.addEventListener('click', handler);
    }
    const buttons = el('div', 'hud-buttons');
    buttons.append(again, roam, leave);
    const quote = el('blockquote', 'hud-quote',
        '“…then all collapsed, and the great shroud of the sea rolled on as it rolled five thousand years ago.”');
    ending.append(
        el('p', 'hud-kicker', 'Finis'),
        el('h2', 'hud-title', 'The Pequod is sunk'),
        quote,
        el('p', 'hud-cite', 'Herman Melville, Moby-Dick'),
        buttons,
    );

    for (const [card, id] of [[intro, 'hud-intro-title'], [ending, 'hud-ending-title']]) {
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-labelledby', id);
        card.querySelector('.hud-title').id = id;
    }

    root.append(quest, exit, toast, chart, island, intro, ending);
    document.body.appendChild(root);

    // ---------------------------------------------------------------------------------------
    function setOpen(node, open) {
        node.classList.toggle('is-open', open);
        node.inert = !open; // closed cards can be neither clicked, tabbed into nor read out
        root.classList.toggle('has-island', island.classList.contains('is-open'));
        root.classList.toggle('has-card', [intro, ending].some((card) => card.classList.contains('is-open')));
    }
    for (const node of [island, intro, ending]) setOpen(node, false);

    function setCount(n) {
        counter.setAttribute('aria-label', `${n} of ${goal} squid eaten`);
        [...counter.children].forEach((icon, i) => icon.classList.toggle('is-eaten', i < n));
    }
    setCount(0);

    let hunted = false; // is the ship the thing to swim for?
    function setPhase(phase) {
        hunted = phase === 'powered';
        if (QUEST[phase]) questText.textContent = QUEST[phase];
        quest.classList.toggle('is-powered', phase === 'powered');
    }

    function say(text, seconds = 3.2) {
        toast.textContent = text;
        toast.classList.add('is-open');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('is-open'), seconds * 1000);
    }

    function showIsland(spec) {
        if (!spec) {
            setOpen(island, false);
            return;
        }
        setOpen(island, true); // before the text changes, so that screen readers announce it
        const card = spec.card;
        islandKicker.textContent = card.kicker || '';
        islandTitle.textContent = card.title;
        islandBody.textContent = card.body;
        islandList.replaceChildren(...(card.list || []).map((line) => el('li', '', line)));
        islandList.hidden = !card.list;
    }

    // --- the sea chart: north up, like the screen ---------------------------------------
    // Marks are drawn around (0, 0), in CSS pixels at the full chart size.
    const marks = {
        dome() {
            ctx.fillStyle = '#c8921a';
            ctx.beginPath();
            ctx.arc(0, 1, 4.5, Math.PI, 0);
            ctx.fill();
            ctx.fillRect(-6, 1, 12, 3);
            ctx.fillRect(-0.7, -6, 1.4, 3);
        },
        tower() {
            ctx.fillStyle = '#8f6a3c';
            ctx.fillRect(-2, -4, 4, 9);
            ctx.fillStyle = '#b8452c';
            ctx.beginPath();
            ctx.moveTo(-3.4, -4); ctx.lineTo(0, -8); ctx.lineTo(3.4, -4);
            ctx.fill();
        },
        peak() {
            ctx.fillStyle = '#6c7a87';
            ctx.beginPath();
            ctx.moveTo(-8, 5); ctx.lineTo(-1, -7); ctx.lineTo(3, 0); ctx.lineTo(5, -3); ctx.lineTo(9, 5);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(-3.6, -2.5); ctx.lineTo(-1, -7); ctx.lineTo(1.4, -2.8); ctx.lineTo(-0.8, -1.4);
            ctx.fill();
        },
        anteater() { // facing left: long snout, humped back, brush of a tail
            ctx.fillStyle = '#6b4a2f';
            ctx.beginPath();
            ctx.moveTo(-10, 3.4);
            ctx.quadraticCurveTo(-6, -1.6, -3, -2.4);
            ctx.quadraticCurveTo(1, -5, 4.4, -1.6);
            ctx.quadraticCurveTo(8, -5.4, 10.5, -3.4);
            ctx.quadraticCurveTo(9.6, 2.4, 4.6, 2);
            ctx.lineTo(4.4, 5.6); ctx.lineTo(2.2, 5.6); ctx.lineTo(1.8, 2.6);
            ctx.lineTo(-1.4, 2.6); ctx.lineTo(-1.6, 5.6); ctx.lineTo(-3.8, 5.6); ctx.lineTo(-4, 1);
            ctx.closePath();
            ctx.fill();
        },
    };

    function drawChart(play, islands) {
        if (!size) sizeChart();
        if (!size) return;
        const c = size / 2;
        const scale = (c - 5) / (WORLD_RADIUS + 8);
        const zoom = size < 130 ? 0.85 : 1; // marks shrink less than the chart does

        // draw something at a place on the map, turned to its heading
        const at = (place, heading, paint) => {
            ctx.save();
            ctx.translate(c + place.x * scale, c + place.z * scale);
            ctx.scale(zoom, zoom);
            ctx.rotate(-heading);
            paint();
            ctx.restore();
        };

        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, size, size);

        // parchment
        ctx.fillStyle = '#f5ecd9';
        ctx.beginPath();
        ctx.arc(c, c, c, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(c, c, c - 1, 0, Math.PI * 2);
        ctx.clip();

        // compass lines
        ctx.strokeStyle = 'rgba(165, 138, 92, 0.4)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(c, 13); ctx.lineTo(c, size - 4);
        ctx.moveTo(4, c); ctx.lineTo(size - 4, c);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(c, c, (c - 5) * 0.55, 0, Math.PI * 2);
        ctx.stroke();

        // islands
        for (const it of islands) {
            const x = c + it.x * scale, y = c + it.z * scale;
            ctx.fillStyle = '#d6c08a';
            ctx.beginPath();
            ctx.arc(x, y, it.radius * scale + 2.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#b3cc93';
            ctx.beginPath();
            ctx.arc(x, y, it.radius * scale + 0.5, 0, Math.PI * 2);
            ctx.fill();
            if (marks[it.chart]) at(it, 0, marks[it.chart]);
        }

        // squid
        ctx.fillStyle = '#cf5a3e';
        for (const squid of play.squids) {
            if (!squid.alive) continue;
            at(squid, 0, () => {
                ctx.beginPath();
                ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // ship: a little dark hull pointing where it sails, ringed once it is the quarry
        if (play.ship.afloat) {
            at(play.ship, play.ship.heading, () => {
                ctx.fillStyle = '#3f2c1c';
                ctx.beginPath();
                ctx.moveTo(0, 8); ctx.quadraticCurveTo(5, 1, 3, -6);
                ctx.lineTo(-3, -6); ctx.quadraticCurveTo(-5, 1, 0, 8);
                ctx.fill();
                if (hunted) {
                    ctx.strokeStyle = '#b04a35';
                    ctx.lineWidth = 1.8;
                    ctx.beginPath();
                    ctx.arc(0, 0, 11, 0, Math.PI * 2);
                    ctx.stroke();
                }
            });
        }

        // whale: white, outlined in sea blue so it shows on the parchment
        at(play.whale, play.whale.heading, () => {
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#1e6091';
            ctx.lineWidth = 1.7;
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(0, 7);
            ctx.bezierCurveTo(6, 7, 4.5, -1, 1.2, -5);
            ctx.lineTo(4.6, -9); ctx.lineTo(0, -7.6); ctx.lineTo(-4.6, -9); ctx.lineTo(-1.2, -5);
            ctx.bezierCurveTo(-4.5, -1, -6, 7, 0, 7);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        });

        ctx.restore();

        // N
        ctx.fillStyle = '#7a5f35';
        ctx.font = 'italic 11px "Libre Baskerville", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('N', c, 12);
    }

    return {
        root,
        show() {
            root.hidden = false;
            sizeChart();
            // let the browser register the un-hide before fading in
            requestAnimationFrame(() => root.classList.add('is-open'));
        },
        hide() {
            root.classList.remove('is-open');
            clearTimeout(toastTimer);
            toast.classList.remove('is-open');
            for (const node of [island, intro, ending]) setOpen(node, false);
            root.hidden = true;
        },
        setCount,
        setPhase,
        say,
        showIsland,
        showIntro(open) { setOpen(intro, open); if (open) start.focus({ preventScroll: true }); },
        showEnding(open) { setOpen(ending, open); if (open) again.focus({ preventScroll: true }); },
        drawChart,
    };
}
