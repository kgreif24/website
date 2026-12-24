# The white whale game

A small 3D game that lives behind the website. The sea, with its four islands,
is the page background, always seen from the same fixed point. Clicking the white
whale at the bottom of the page lifts the content away and hands you the whale:
eat three squid, then sink the ship that has been following you. The game says
none of this: there are no instructions, only three squid that appear in the
corner as they are eaten. When the ship is sunk another ship collects the
floating coffin while a line of Melville rises from the foot of the screen; the
line fades when she has gone, and the sea is then yours to swim until you ask
for the page back. The picture never scrolls; everything happens in that one
view.

Everything is plain ES modules loaded straight by the browser. There is no build
step: GitHub Pages serves these files as they are, and all the work happens in
the visitor's browser.

## Layout

    game/
      boot.js            loaded by index.html; starts main.js once the page is idle
      main.js            renderer, loop, camera, page <-> game switching
      world.js           the fixed view, the sea, the islands and where they sit
      play.js            game rules: whale, ship, squid, harpoons, ending
      input.js           keyboard and pointer steering
      hud.js             squid counter, island cards and the closing quote
      game.css           styles for the sea canvas, the whale button and what hud.js draws
      lib/kit.js         palette + low-poly building helpers (start here)
      lib/stage.js       lights and the sea surface
      islands/*.js       one file per island
      entities/*.js      whale, squid, and the two ships (the Pequod and the Rachel share ship.js)
      dev/               development helpers (model previewer, URL scripting); not used by the site
      vendor/three/      three.js, vendored (MIT)

## Running it locally

Modules do not load from `file://`, so serve the folder:

    python3 -m http.server 8000        # from the repository root
    open http://localhost:8000/                                   # the site
    open "http://localhost:8000/game/dev/preview.html?m=islands/alps.js"   # one model

`preview.html` documents its query parameters at the top of the file.

### Testing without clicking

Adding `?debug=` to the site's URL scripts the game (see the top of
`dev/debug.js`): `index.html?debug=play,tp:14:-96,eat:3,skip:2` enters the
game, moves the whale next to the Alps, feeds it three squid and runs two
seconds. In this mode the page holds its `load` event until the scene is set, so
headless Chrome can photograph it:

    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
        --window-size=1440,900 --virtual-time-budget=4000 --screenshot=shot.png \
        "http://localhost:8000/index.html?debug=play,skip:4"

`dev/frame.html?w=390&h=844&debug=...` shows the site in a phone-sized frame.

A headless screenshot is taken the moment the page finishes loading, which is
before the site (without `debug`) has fetched the sea in its idle time. To see
that real path, open the site in a normal browser.

## Conventions for models

**Space.** `+Y` is up and `y = 0` is calm sea level; waves reach about `y = ±0.9`.
The camera is fixed: it sits to the south, looking from `+Z` towards `-Z`, 45°
above the horizon, with no perspective (see `VIEW` in `world.js`). So `+Z` is the
*front* of an island (towards the viewer) and `+X` is screen-right. One unit is
roughly one metre in a toy world: the whale is 10 units long, and the whole
screen is about 260 units wide on a laptop.

**Look.** Low-poly, flat-shaded, matte. Build from the helpers in `lib/kit.js`
(`box`, `cyl`, `cone`, `ball`, `mat`, the `C` palette, `islandBase`, `pine`,
`roundTree`, `palm`). No textures, no image or model files, no extra libraries,
nothing shiny. Chunky and charming beats accurate.

**Determinism.** Use `rng(seed)` from the kit, never `Math.random()`, so the
world looks the same on every visit.

**Cost.** Call `bake(group)` on the static parts of a model: it merges them into
a single mesh (one draw call). Mark anything that moves with
`userData.keep = true` *before* baking. Keep moving parts to a few dozen meshes
and `update()` free of allocations (no `new` per frame).

**Ownership of transforms.** The game positions and rotates the object you
return as `group`. Do your own animation on children of it, never on `group`
itself.

### Islands: `game/islands/<name>.js`

    export function create() {
        return {
            group,           // THREE.Group, origin at the island centre on the sea surface
            radius,          // collision radius at the waterline; the whale and ship stay outside it
            update(dt, t),   // dt = seconds since last frame, t = seconds since start
        };
    }

Put the tallest things near the middle of the island so they do not hide the
water behind them.

Each island sits in one corner of the screen. `world.js` lists them (`ISLANDS`)
with their corner, their height and the text of their card, and `layout()` places
them for the current window shape, so nothing in the game may assume an island's
position. All four corners are taken: a fifth island needs a new slot in
`layout()` as well as an entry in the list.

### Creatures and the ship: `game/entities/<name>.js`

Same shape, with the model facing `+Z`, its origin on the waterline at the middle
of its body, and `update(dt, t, state)` taking a small state object. See the top
of each file for the exact fields.
