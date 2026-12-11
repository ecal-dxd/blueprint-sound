// Builds dist/: ESM (dist/index.js), the CDN script (dist/blueprint-sound.iife.js,
// global BlueprintSound), type declarations and bio-schema.json.
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

const common = { entryPoints: ['src/index.ts'], bundle: true, platform: 'browser', target: 'es2020', sourcemap: true, logLevel: 'info' };
await build({ ...common, format: 'esm', outfile: 'dist/index.js' });
await build({ ...common, format: 'iife', globalName: 'BlueprintSound', minify: true, outfile: 'dist/blueprint-sound.iife.js' });

execSync('npx tsc -p tsconfig.build.json', { stdio: 'inherit' });
copyFileSync('src/schema/bio-schema.json', 'dist/bio-schema.json');
