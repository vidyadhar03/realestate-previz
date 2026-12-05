import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * One codebase, one asset set per deployment.
 *
 *   VITE_ASSET_SET=blender   npm run build   -> dist/ with media/blender only
 *   VITE_ASSET_SET=photoreal npm run build   -> dist/ with media/photoreal only
 *
 * The build fails (with the list of missing files) if the chosen set's manifest or any still,
 * fallback, video or hotspot matte it references is missing, so an unfinished set is never deployed.
 * The dev server is unaffected: every built set stays switchable there with ?set=<id>.
 */
function assetSet(): Plugin {
  const set = process.env.VITE_ASSET_SET || 'blender';
  const pub = resolve(__dirname, 'public', 'media');
  let outDir = 'dist';
  return {
    name: 'tgh-asset-set',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    buildStart() {
      const dir = join(pub, set);
      const mf = join(dir, 'manifest.json');
      const hint = `Build the set first: npm run media${set === 'blender' ? '' : `:${set}`}  (see README → Asset sets).`;
      if (!/^[a-z0-9-]+$/.test(set)) this.error(`VITE_ASSET_SET="${set}" is not a valid asset-set id.`);
      if (!existsSync(mf)) this.error(`Asset set "${set}": public/media/${set}/manifest.json not found. ${hint}`);
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      if (m.assetSet?.id !== set) this.error(`public/media/${set}/manifest.json declares asset set "${m.assetSet?.id}".`);
      const files = new Set<string>();
      for (const n of Object.values<any>(m.nodes)) {
        files.add(n.still.src);
        if (n.still.fallback) files.add(n.still.fallback);
        if (n.hotspots?.matte) files.add(n.hotspots.matte);
      }
      for (const e of Object.values<any>(m.edges)) if (e.kind === 'video') files.add(e.video.src);
      const missing = [...files].filter((f) => !existsSync(join(dir, f)));
      if (missing.length) this.error(`Asset set "${set}" is incomplete — missing:\n  ${missing.join('\n  ')}\n${hint}`);
      this.info?.(`asset set "${set}": ${files.size} media files verified`);
    },
    writeBundle() {
      const media = join(outDir, 'media');
      for (const d of readdirSync(media, { withFileTypes: true })) {
        if (d.isDirectory() && d.name !== set) rmSync(join(media, d.name), { recursive: true, force: true });
      }
      const m = JSON.parse(readFileSync(join(pub, set, 'manifest.json'), 'utf8'));
      const index = { default: set, sets: [{ id: set, label: m.assetSet.label, manifest: `media/${set}/manifest.json` }] };
      writeFileSync(join(media, 'sets.json'), JSON.stringify(index, null, 1));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), assetSet()],
  server: { host: true, port: 5180 },
  preview: { host: true, port: 5181 },
  build: { target: ['es2020', 'safari15', 'chrome100'], assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
