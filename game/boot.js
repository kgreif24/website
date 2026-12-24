// Loads the sea behind the page without getting in the page's way.
//
// The page works without any of this: no WebGL (or no JavaScript) simply means
// the plain blue background stays and the whale button never appears.

const canvas = document.getElementById('sea');
const button = document.getElementById('whale-button');

function hasWebGL() {
    try {
        const probe = document.createElement('canvas');
        return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'));
    } catch {
        return false;
    }
}

function load(options) {
    return import('./main.js')
        .then(({ startGame }) => startGame({ canvas, button, ...options }))
        .catch((error) => console.warn('The sea could not be loaded:', error));
}

if (canvas && button && hasWebGL()) {
    const saveData = navigator.connection && navigator.connection.saveData;
    if (new URLSearchParams(location.search).has('debug')) {
        // Development (see game/dev/debug.js): start at once, and hold the page's
        // load event until the scripted scene is in place, so screenshots catch it.
        const game = await load();
        if (game) await game.scripted;
    } else if (saveData) {
        // On a data-saving connection, fetch nothing until the visitor asks to play.
        button.hidden = false;
        button.addEventListener('click', () => load({ enterNow: true }), { once: true });
    } else {
        // Otherwise wait until the page itself has finished loading and the browser is idle.
        const whenIdle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
        const begin = () => whenIdle(() => load());
        if (document.readyState === 'complete') begin();
        else window.addEventListener('load', begin, { once: true });
    }
}
