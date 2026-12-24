# three.js (vendored)

three.js 0.188.0 (MIT, see LICENSE), vendored so the site has no build step and
no runtime dependency on a third-party CDN.

The two files are the Terser-minified builds served by jsDelivr, saved under the
un-minified names so that the internal `./three.core.js` import resolves:

    https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.min.js -> three.module.js
    https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.core.min.js   -> three.core.js

To upgrade, re-download both files for the new version and keep the names.
