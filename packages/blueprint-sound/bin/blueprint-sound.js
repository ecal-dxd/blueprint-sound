#!/usr/bin/env node
// npx blueprint-sound serve [folder]: see src/node/cli.ts (ticket T08).
//
// Published package: runs the built dist/node/cli.js.
// Inside the repository: runs the TypeScript source with tsx, so the command
// works before `npm run build` and always runs the code you just changed.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  console.error(`blueprint-sound needs Node.js 20 or newer (you have ${process.version}). Install the LTS version from https://nodejs.org`);
  process.exit(1);
}

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const source = new URL('../src/node/cli.ts', import.meta.url);
const built = new URL('../dist/node/cli.js', import.meta.url);

async function loadCli() {
  if (existsSync(source)) {
    try {
      const { tsImport } = await import('tsx/esm/api');
      return await tsImport(source.href, import.meta.url);
    } catch (e) {
      if (!existsSync(built)) {
        console.error('blueprint-sound: could not run the source code. In the repository, run: npm install');
        throw e;
      }
    }
  }
  if (existsSync(built)) return import(built.href);
  console.error('blueprint-sound: this copy is not built (dist/node/cli.js is missing). In the repository, run: npm run build');
  process.exit(1);
}

const cli = await loadCli();
const code = await cli.main(process.argv.slice(2), { packageRoot });
// Exit now: a phone's keep-alive connection must not hold the terminal.
process.exit(code);
