// Everything drawn on top of the sea while playing: the quest and squid
// counter, messages, island cards, and the opening/ending cards.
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
    let endingFocus = 0;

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
    const cite = el('p', 'hud-cite', 'Herman Melville, ');
    cite.append(el('cite', '', 'Moby-Dick'));
    ending.append(
        el('p', 'hud-kicker', 'Finis'),
        el('h2', 'hud-title', 'The Pequod is sunk'),
        quote,
        cite,
        buttons,
    );

    for (const [card, id] of [[intro, 'hud-intro-title'], [ending, 'hud-ending-title']]) {
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-labelledby', id);
        card.querySelector('.hud-title').id = id;
    }

    root.append(quest, exit, toast, island, intro, ending);
    document.body.appendChild(root);

    // ---------------------------------------------------------------------------------------
    function setOpen(node, open) {
        node.classList.toggle('is-open', open);
        node.inert = !open; // closed cards can be neither clicked, tabbed into nor read out
        root.classList.toggle('has-card', [intro, ending].some((card) => card.classList.contains('is-open')));
    }
    for (const node of [island, intro, ending]) setOpen(node, false);

    function setCount(n) {
        counter.setAttribute('aria-label', `${n} of ${goal} squid eaten`);
        [...counter.children].forEach((icon, i) => icon.classList.toggle('is-eaten', i < n));
    }
    setCount(0);

    function setPhase(phase) {
        if (QUEST[phase]) questText.textContent = QUEST[phase];
        quest.classList.toggle('is-powered', phase === 'powered');
    }

    // A southern island's card hangs at the top of the screen, where messages go:
    // while it is there, messages appear below it, or at the foot of a short screen.
    function placeToast() {
        const under = island.classList.contains('is-open') && island.classList.contains('is-top');
        const low = under && root.clientHeight <= 500;
        toast.style.top = low ? 'auto' : under ? `${island.offsetTop + island.offsetHeight + 12}px` : '';
        toast.style.bottom = low ? 'var(--hud-bottom)' : '';
    }
    window.addEventListener('resize', () => { if (!root.hidden) placeToast(); });

    function say(text, seconds = 3.2) {
        toast.textContent = text;
        toast.classList.add('is-open');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('is-open'), seconds * 1000);
    }

    function showIsland(spec) {
        if (!spec) {
            setOpen(island, false);
            placeToast();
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
        placeToast();
    }

    return {
        root,
        show() {
            root.hidden = false;
            // let the browser register the un-hide before fading in
            requestAnimationFrame(() => root.classList.add('is-open'));
        },
        hide() {
            root.classList.remove('is-open');
            clearTimeout(toastTimer);
            toast.classList.remove('is-open');
            for (const node of [island, intro, ending]) setOpen(node, false);
            placeToast();
            root.hidden = true;
        },
        setCount,
        setPhase,
        say,
        showIsland,
        showIntro(open) { setOpen(intro, open); if (open) start.focus({ preventScroll: true }); },
        showEnding(open) {
            setOpen(ending, open);
            clearTimeout(endingFocus);
            if (open) {
                // nothing said during the round should hang over the last card
                clearTimeout(toastTimer);
                toast.classList.remove('is-open');
            }
            // Wait a moment before focusing "Play again": someone tapping Space
            // (to spout) as the card appears should not restart the game by accident.
            if (open) endingFocus = setTimeout(() => again.focus({ preventScroll: true }), 700);
        },
    };
}
