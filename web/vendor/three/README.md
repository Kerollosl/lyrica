`three.mjs` is three.js 0.187.0 (MIT, see LICENSE), bundled with only the parts `web/record.mjs` uses. To rebuild it, list the needed names in an `entry.mjs` that re-exports them from `three` and run:

```sh
npm pack three@0.187.0 && tar xzf three-0.187.0.tgz
npx esbuild entry.mjs --bundle --minify --format=esm --legal-comments=inline --outfile=web/vendor/three/three.mjs
```
