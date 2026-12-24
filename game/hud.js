// Everything drawn on top of the sea while playing: the squid eaten so far,
// the way back to the site, island cards and the quote that marks the ending. The game
// explains nothing in words; what to do is for the visitor to find out.
// Plain DOM, styled in game/game.css.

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

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function createHud({ goal, onExit }) {
    const root = el('div', 'game-hud');
    root.hidden = true;
    // takes the keyboard focus while playing, and tells a screen reader the way out
    root.tabIndex = -1;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'The white whale, a small game. Press Escape to return to the site.');

    // --- squid eaten so far: each one pops up as it is eaten ------------------------
    const counter = el('div', 'hud-squid');
    counter.setAttribute('role', 'img');
    counter.innerHTML = SQUID_ICON.repeat(goal);

    // --- leave ------------------------------------------------------------------
    const exit = el('button', 'hud-exit');
    exit.type = 'button';
    exit.innerHTML = CROSS_ICON; // small screens show this instead of the words
    exit.append(el('span', 'hud-exit-text', 'Back to the site'));
    exit.addEventListener('click', onExit);

    // --- island card ----------------------------------------------------------------
    const island = el('article', 'hud-card hud-island');
    island.setAttribute('aria-live', 'polite');
    const islandKicker = el('p', 'hud-kicker');
    const islandTitle = el('h2', 'hud-title');
    const islandBody = el('p', 'hud-body');
    const islandList = el('ul', 'hud-list');
    island.append(islandKicker, islandTitle, islandBody, islandList);

    // --- quote: rises from the foot of the screen once the ship is sunk, and fades
    //     when the ending has played out -------------------------------------------
    const finale = el('figure', 'hud-finale');
    finale.setAttribute('role', 'status');
    const cite = el('figcaption', 'hud-cite', 'Herman Melville, ');
    cite.append(el('cite', '', 'Moby-Dick'));
    finale.append(
        el('blockquote', 'hud-quote',
            '“…then all collapsed, and the great shroud of the sea rolled on as it rolled five thousand years ago.”'),
        cite,
    );

    root.append(counter, exit, island, finale);
    document.body.appendChild(root);

    // ---------------------------------------------------------------------------------------
    function setOpen(node, open) {
        node.classList.toggle('is-open', open);
        node.inert = !open; // closed, it can be neither clicked, tabbed into nor read out
    }
    for (const node of [island, finale]) setOpen(node, false);

    function setCount(n) {
        counter.setAttribute('aria-label', n === 1 ? '1 squid eaten' : `${n} squid eaten`);
        [...counter.children].forEach((icon, i) => icon.classList.toggle('is-eaten', i < n));
        counter.classList.toggle('is-full', n >= goal);
    }
    setCount(0);

    function showIsland(spec) {
        if (!spec) {
            setOpen(island, false);
            return;
        }
        // at the far end of the screen from the island, never over it or the whale
        island.classList.toggle('is-top', spec.corner === 'sw' || spec.corner === 'se');
        setOpen(island, true); // before the text changes, so that screen readers announce it
        const card = spec.card;
        islandKicker.textContent = card.kicker || '';
        islandTitle.textContent = card.title;
        islandBody.textContent = card.body;
        islandList.replaceChildren(...(card.list || []).map((line) => el('li', '', line)));
        islandList.hidden = !card.list;
    }

    return {
        root,
        show() {
            root.hidden = false;
            root.focus({ preventScroll: true });
            // let the browser register the un-hide before fading in
            requestAnimationFrame(() => root.classList.add('is-open'));
        },
        hide() {
            root.classList.remove('is-open');
            for (const node of [island, finale]) setOpen(node, false);
            root.hidden = true;
        },
        setCount,
        showIsland,
        // high: come to rest in the upper half of the screen instead of at its foot
        showFinale(open, high = false) {
            if (open) finale.classList.toggle('is-high', high);
            setOpen(finale, open);
        },
    };
}
