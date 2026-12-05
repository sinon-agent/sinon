# apps/landing

Owner: Izhar. Next.js 16, Tailwind 4, deployed at `sinonai.xyz`. Read `AGENTS.md` first.

Hook, how it works (recon, attack, proof), packages and prices, live stats read from the ledger
(scans, profit, findings proven). Copy follows `docs/sinon-design-v4.md`; when a price, rule or
agent changes there, change it here in the same PR.

## Layout

- `src/app/page.tsx`: the page markup (static). `src/app/layout.tsx`: metadata and the boot script.
- `src/app/globals.css`: tokens and every style. Tailwind's theme and utilities are imported, its
  preflight is not, so the page keeps its own base styles.
- `src/app/site.tsx`: starts the page scripts in the browser (`src/site/main.js`).
- `src/site/`: plain JavaScript modules. `cloud.js` renders the scene (three.js, dithered points),
  `shapes.js` reads the models, `carve.js` shapes the bust's face, `scroll.js`, `snap.js` and
  `motion.js` drive the camera from the scroll, the rest are page effects and panels.
- `public/assets/*.bin`: the 3D models, packed.

## Models

`scripts/pack-meshes.mjs` turns baked `.mesh` files into the `.bin` files the page loads: it
simplifies each model (share per model in `RATIO`), never moving a vertex and keeping material
borders sharp, then encodes it with the meshopt codec and gzips it. `unpackMesh()` in
`src/site/shapes.js` undoes that in the browser. The baked `.mesh` sources are not committed.

```sh
node scripts/pack-meshes.mjs <dir with bust.mesh, horse.mesh, soldier.mesh, hero.mesh>
```

## Live stats

The ledger box shows `—` for every figure until it reads the HCS ledger (`GET /v1/ledger`). An
unread figure is a dash, never a zero.
