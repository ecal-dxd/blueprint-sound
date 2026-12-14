// Builds dist/: ESM (dist/index.js), the CDN script (dist/blueprint-sound.iife.js,
// global BlueprintSound), the optional Tone.js add-on (dist/tonejs.js and
// dist/tonejs.iife.js, global BlueprintSoundToneJs), type declarations,
// bio-schema.json and the Node code of the `serve` command (dist/node/, ticket T08).
//
// The root `npm run build` then builds the apps and runs scripts/assets.ts,
// which copies the player into dist/player/ and the starter pack into
// dist/packs/drone-starter/. Building this package alone clears those folders.
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

const common = { entryPoints: ['src/index.ts'], bundle: true, platform: 'browser', target: 'es2020', sourcemap: true, logLevel: 'info' };
await build({ ...common, format: 'esm', outfile: 'dist/index.js' });
await build({ ...common, format: 'iife', globalName: 'BlueprintSound', minify: true, outfile: 'dist/blueprint-sound.iife.js' });

// The optional Tone.js add-on (blueprint-sound/tonejs): its own small bundles,
// so pages that don't use it load nothing more. It never imports Tone.js.
const tonejs = { ...common, entryPoints: ['src/tonejs/index.ts'] };
await build({ ...tonejs, format: 'esm', outfile: 'dist/tonejs.js' });
await build({ ...tonejs, format: 'iife', globalName: 'BlueprintSoundToneJs', minify: true, outfile: 'dist/tonejs.iife.js' });

// Node-only code (never part of the browser bundles): each top-level
// src/node/*.ts becomes dist/node/<name>.js. npm packages stay external, so
// they must be listed in the package's dependencies.
const nodeEntries = existsSync('src/node')
  ? readdirSync('src/node')
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && !f.endsWith('.test.ts'))
      .map((f) => `src/node/${f}`)
  : [];
if (nodeEntries.length > 0) {
  await build({
    entryPoints: nodeEntries,
    outdir: 'dist/node',
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    packages: 'external',
    sourcemap: true,
    logLevel: 'info',
  });
}

execSync('npx tsc -p tsconfig.build.json', { stdio: 'inherit' });
copyFileSync('src/schema/bio-schema.json', 'dist/bio-schema.json');
// dist/schema/index.d.ts imports './bio-schema.json' for the type of `schema`.
// tsc drops the source's `with { type: 'json' }` from that import; put it back,
// or projects with "module": "NodeNext" and skipLibCheck off get error TS1543.
copyFileSync('src/schema/bio-schema.json', 'dist/schema/bio-schema.json');
const schemaTypes = 'dist/schema/index.d.ts';
writeFileSync(
  schemaTypes,
  readFileSync(schemaTypes, 'utf8').replace(/from '\.\/bio-schema\.json';/, "from './bio-schema.json' with { type: 'json' };"),
);
