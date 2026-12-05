# The Grand Hotel — cinematic booking demo

A media-driven mobile booking journey. The page shows pre-rendered stills and video transitions only. It has no 3D runtime, no WebGL and no model loading.

It is a static site with no backend. The booking is simulated and no payment is taken. The Blender previz is live at https://realestate-previz-epr.pages.dev.

```
Exterior (master / side / aerial) → Floor select (on the master still) → Corridor (door hotspots)
  → Suite tour → Dates & guests → Summary → Confirmation
```

## Run it

```bash
npm install
npm run dev          # http://localhost:5180  (also printed: the LAN URL for testing on a phone)
```

On a phone, open the LAN URL while on the same Wi-Fi.

| URL flag | Effect |
|---|---|
| `?demo` | Start from an empty booking. |
| `?debug` | Opens the debug panel: node, edge log, frame fit, hotspot outlines. |
| `?set=<id>` | Load another asset set, e.g. `?set=photoreal` once it has been built. |
| `?calibrate=1` | Opens the hotspot calibration tool. Works with `npm run dev` only. |

Production build: run `npm run build`, then `npm run preview` (served on port 5181).

The build is static and every path is relative, so any static host works. Deployment is covered in [Deployment](#deployment-cloudflare-pages-free).

Node.js 22.12 or newer is required (`.node-version` pins 22 for Cloudflare).

## Project layout

```
src/media/      manifest schema + loader, media cache, frame fit, double-buffered MediaEngine, stage
src/nav/        navigation state machine (nodes = stills, edges = transitions), history sync
src/booking/    mock pricing, availability, booking store (sessionStorage)
src/ui/         screens: Exterior, FloorSelect, Corridor, Suite, Sheets, Transition, Calibrate (dev)
src/data/       inventory.json (unavailable suites), pricing.json (rates and rules)
media-src/<set> manifest.template.json + hotspot geometry for each asset set
public/media/   generated web assets + manifest.json per set, sets.json index
tools/          media + hotspot pipelines (Python / Blender, offline only)
tests/          unit (Vitest) and end-to-end (Playwright) tests
```

Each asset set has its own manifest: `media-src/<set>/manifest.template.json`. It declares:

- every node (screen, still, hotspot reference, actions);
- every edge (video, dip, crossfade or UI);
- per-edge options such as `startBlendMs`, captions and `skippable`;
- a preload map.

The app reads everything from the generated `public/media/<set>/manifest.json`. No media path is hard-coded.

## Asset sets

### `blender` (current placeholders)

```bash
npm run media        # copy / faststart / reverse the source videos, encode stills, merge hotspots, score continuity
```

The originals are not in this repository. The script reads them from the original project folder, which is this folder's parent by default, or `$TGH_SOURCE_ROOT`. It reads the approved project assets and never writes to them.

The generated web media in `public/media/blender/` is committed, so a plain clone builds and deploys without the originals. Their sha256 is checked before and after every run.

It writes:

- `public/media/blender/`;
- `public/media/sets.json`;
- `media-src/blender/continuity_report.json`, which holds the SSIM between each video's first and last frame and its node stills.

### `photoreal` (awaiting delivery)

The template is `media-src/photoreal/manifest.template.json`. It has the same nodes, edges and routes as `blender`, so the app needs no changes for it.

1. Put the delivered files in `media-src/photoreal/incoming/` using the names the template lists:

   - stills: `ext_master.png`, `ext_side.png`, `ext_aerial.png`, `corridor_start.png`, `suite_window.png`;
   - videos: `master_to_side.mp4`, `master_to_aerial.mp4`, `exterior_to_corridor.mp4`, `corridor_to_suite.mp4`.

   The reverse transitions are built automatically. Each video must start and end exactly on its node stills.

   Recommended encoding: H.264 High, yuv420p, 1080×1920 or 720×1280, CRF about 20, a keyframe every 1 s, no audio.

2. Check the inputs: `python3 tools/sync_media.py photoreal --check`. It lists any missing files and writes nothing.
3. Calibrate the hotspots for the new stills (see below), then save the result as `media-src/photoreal/hotspots/hotspots.json`.
4. Build the set with `npm run media:photoreal`, then open `http://localhost:5180/?set=photoreal`.

   Builds use `VITE_ASSET_SET`. `npm run build:photoreal` ships only `media/photoreal/`.

   If the set is missing or incomplete, the build stops and lists the missing files.

5. Read the continuity report. Any edge whose SSIM is below 0.97 is flagged `CHECK`.
6. Commit `public/media/photoreal/` and `media-src/photoreal/hotspots/hotspots.json`.

   Do not commit the raw files in `incoming/`; `.gitignore` excludes them.

   Then deploy the second site as described below.

## Hotspots

**Blender set.** This needs the original `.blend` files, which are not in this repository. Geometry is extracted offline from the Blender scenes with read-only ray casts. Nothing is rendered and nothing is saved back to the scenes.

```bash
npm run hotspots     # Blender id-maps -> OpenCV outlines -> media-src/blender/hotspots/hotspots.json + floor occlusion matte
npm run media        # merge into the manifest
```

**Other sets: `?calibrate=1`.** Run `npm run dev` and open `http://localhost:5180/?calibrate=1` on a desktop, where the whole 9:16 frame is visible.

1. Pick **Floors** or **Doors**, then **Load still…** with the new set's image.
2. Drag the four handles onto the matching corners:
   - floors: the tower's outer corners at floor 14 (top) and floor 1 (bottom);
   - doors: the corners of the visible door frames.
3. Arrow keys nudge the selected handle by 1 px; hold Shift to move 10 px.
4. Check that every outline sits on the architecture. Handles are remembered in the browser's local storage.
5. Click **Export** to download `hotspots.json`, which contains both floors and doors.

The Blender occlusion matte is not carried over to other sets.

## Tests

```bash
npm test             # unit: pricing, manifest validation/topology, homography
npm run e2e          # Playwright: iPhone 15 (WebKit) + Pixel 7 (Chrome) — full journey, side/aerial routes,
                     # back navigation, rapid taps, video failure fallback, 5 phone viewports, slow network, desktop
```

The end-to-end tests check every animation frame for blank or black frames during transitions.

They also save screenshots of each step at each viewport to `test-results/screens/`.

To run the same suite against a deployed site, set `E2E_BASE_URL`, e.g. `E2E_BASE_URL=https://realestate-previz-epr.pages.dev npx playwright test`. No local server is started then.

Playwright's bundled Chromium cannot play H.264, so the Android project uses the installed Google Chrome (`channel: 'chrome'`).

## Deployment (Cloudflare Pages, free)

One repository and one codebase produce two independent static sites. Each Cloudflare Pages project builds the same `main` branch with a different `VITE_ASSET_SET`.

| | Blender previz (live) | AI photoreal (later) |
|---|---|---|
| Pages project | `realestate-previz` | `realestate-photoreal` |
| URL | `https://realestate-previz-epr.pages.dev` | `https://realestate-photoreal<suffix>.pages.dev` (Cloudflare shows the final address after the first deploy) |
| Environment variable | `VITE_ASSET_SET=blender` | `VITE_ASSET_SET=photoreal` |
| Media shipped | `media/blender/` only | `media/photoreal/` only |

Both projects use the same build settings:

- Git provider: GitHub `vidyadhar03/realestate-previz`
- Production branch: `main`
- Framework preset: React (Vite)
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: empty (the repository root)
- Node version: 22, from `.node-version`

These are static assets only:

- no Pages Functions, Workers, KV, R2, D1 or Stream, and no custom domain;
- `public/_headers` sets the cache headers;
- `public/404.html` makes unknown paths (including a missing media file) return a real 404 instead of the app shell. The app never changes the URL path, so nothing relies on the fallback;
- Cloudflare's Pages Free limits are 500 builds a month, 20,000 files and 25 MiB per file.

The Blender site uses 91 files; its largest is 2.4 MiB.

**Check before deploying:**

```bash
npm ci && npm test && npm run build:blender && npm run verify:media
```

`verify:media` checks that every stored file exists, that videos are H.264 with fast-start and no audio, and that sizes are within the limits.

### Creating the photoreal site (once the final media is committed)

1. In the Cloudflare dashboard, open **Workers & Pages → Create → Pages → Import an existing Git repository**.
2. Pick `vidyadhar03/realestate-previz` again.
3. Set the project name to `realestate-photoreal` and use the build settings above.
4. Add the environment variable `VITE_ASSET_SET` = `photoreal` for Production. Add it for Preview too if you want preview deployments.
5. Click **Save and Deploy**.

Cloudflare adds a short suffix to the `*.pages.dev` subdomain when the plain name is taken (the Blender site got `-epr`). Use the address the dashboard shows.

If `public/media/photoreal/` is missing or incomplete, this build fails with the list of missing files, and the Blender site is unaffected.

The Blender site keeps running from the same commits because its build ships only `media/blender/`.

Pushes to `main` rebuild both sites. To stop one project rebuilding, use **Settings → Builds → Branch control** or **Pause deployments**.

## Pricing rules (mock)

These live in `src/data/pricing.json` and `src/booking/pricing.ts`.

- **Base rate:** Deluxe Suite $320, Corner Deluxe $360.
- **Floor premium:** +2% per floor above floor 5, and −2% per floor below it.
- **Weekends:** Friday and Saturday nights cost ×1.15.
- **Third guest:** +$40 per night. A suite takes at most 3 guests.
- **Taxes:** included.

Room numbers are the floor followed by the slot: A–D become 01–04, so slot B on floor 9 is 902.

Unavailable suites are listed in `src/data/inventory.json`.

## Known limitations of the placeholder media

- **One suite layout.** The suite tour is the Suite 502 walkthrough, reused for every room. Its door plaque reads "502" and the furniture layout is the same for every suite.
- **Placeholder resolution.** The corridor and suite videos and stills are 360×640 previews, so they look soft on high-density screens.
- **Corridor doors.** The corridor camera shows only doors A and B. C and D are behind the camera, so they can be picked from the suite cards only.
- **Lit Floor 5.** A few Floor 5 windows are lit at the start of `exterior_to_corridor`. A 450 ms start blend hides the jump from the floor-select still.
- **AI stills.** The images in `AI generations/` were not taken from the Blender cameras. They need `?calibrate=1` before they can carry hotspots.
