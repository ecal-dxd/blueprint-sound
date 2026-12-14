import { describe, expect, it } from 'vitest';
import {
  CDN_SCRIPT,
  REQUIRED_FILES,
  checkRelease,
  declarationCandidates,
  duplicates,
  licenceKind,
  packFiles,
  relativeImports,
  type Finding,
  type ReleaseInput,
} from '../scripts/release-rules.js';

const manifest = (license: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: 'blueprint-sound/pack',
    version: 1,
    id: 'drone-starter',
    name: 'Starter drones',
    key: 'D',
    tuning: 440,
    sampleRate: 44100,
    license,
    layers: [
      { id: 'sub', label: 'Sub', file: 'sub.wav' },
      { id: 'air', label: 'Air', file: 'layers/air.wav' },
    ],
    oneshots: { 'eda.burst': ['gust-1.wav'] },
    defaultMappings: [],
    ...extra,
  });

const PACK = 'dist/packs/drone-starter/';

/** A complete, publishable tarball; override parts per test. */
function input(over: Partial<ReleaseInput> & { contents?: Record<string, string> } = {}): ReleaseInput {
  const contents: Record<string, string> = {
    [`${PACK}pack.json`]: manifest('CC0-1.0'),
    ...over.contents,
  };
  const files = over.files ?? [
    ...REQUIRED_FILES.map((r) => ({ path: r.path, size: 100 })),
    { path: 'README.md', size: 100 },
    { path: `${PACK}sub.wav`, size: 50_000 },
    { path: `${PACK}layers/air.wav`, size: 60_000 },
    { path: `${PACK}gust-1.wav`, size: 20_000 },
    { path: `${PACK}LICENSE.txt`, size: 100 },
  ];
  return {
    name: 'blueprint-sound',
    version: '1.0.0',
    size: 2_000_000,
    unpackedSize: 5_000_000,
    readFile: (p) => contents[p] ?? '',
    repoHas: () => true,
    repoPacks: [{ path: 'packs/drone-starter/pack.json', text: manifest('CC0-1.0') }],
    ...over,
    files,
  };
}

const errors = (findings: Finding[]) => findings.filter((f) => f.level === 'error').map((f) => f.message);
const warnings = (findings: Finding[]) => findings.filter((f) => f.level === 'warning').map((f) => f.message);

describe('release check (T10)', () => {
  it('passes a complete tarball with a CC0 pack', () => {
    const findings = checkRelease(input());
    expect(errors(findings)).toEqual([]);
    expect(warnings(findings)).toEqual([]);
    expect(findings.some((f) => f.level === 'ok' && f.message.includes('required files'))).toBe(true);
  });

  it('fails when a required file is missing, with a hint', () => {
    const files = input().files.filter((f) => f.path !== 'dist/player/index.html' && f.path !== 'bin/blueprint-sound.js');
    const errs = errors(checkRelease(input({ files })));
    expect(errs).toHaveLength(2);
    expect(errs[0]).toContain('dist/player/index.html');
    expect(errs[0]).toContain('npm run build');
    expect(errs[1]).toContain('bin/blueprint-sound.js');
  });

  it('turns files of tickets that have not landed into warnings with --allow-pending only', () => {
    const files = input().files.filter((f) => !f.path.startsWith(PACK) && f.path !== 'dist/node/cli.js');
    const notLanded = (p: string) => p !== 'packs/drone-starter/pack.json' && !p.endsWith('src/node/cli.ts');
    const strict = checkRelease(input({ files, repoHas: notLanded }));
    expect(errors(strict)).toHaveLength(2);

    const pending = checkRelease(input({ files, repoHas: notLanded, allowPending: true }));
    expect(errors(pending)).toEqual([]);
    expect(warnings(pending).join('\n')).toMatch(/Pending \(T09\).*\n.*Pending \(T08\)/);

    // Once the source has landed, a missing file is an error again.
    expect(errors(checkRelease(input({ files, allowPending: true })))).toHaveLength(2);
    // And never pending when publishing.
    expect(errors(checkRelease(input({ files, repoHas: notLanded, allowPending: true, publish: true })))).toHaveLength(2);
  });

  it('accepts only CC0 and CC-BY licences (ADR 0002)', () => {
    expect(licenceKind('CC0-1.0')).toBe('cc0');
    expect(licenceKind('cc0')).toBe('cc0');
    expect(licenceKind('CC BY 4.0')).toBe('cc-by');
    expect(licenceKind('CC-BY-3.0')).toBe('cc-by');
    for (const bad of ['CC-BY-SA-4.0', 'CC-BY-NC-4.0', 'MIT', 'All rights reserved', '', undefined, 42]) {
      expect(licenceKind(bad)).toBeNull();
    }
  });

  it('fails on a pack in the tarball with a non-shareable licence', () => {
    const errs = errors(checkRelease(input({ contents: { [`${PACK}pack.json`]: manifest('CC-BY-NC-4.0') } })));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toContain('CC-BY-NC-4.0');
    expect(errs[0]).toContain('ADR 0002');
  });

  it('fails on a pack in the repository with a non-shareable licence, even if not shipped', () => {
    const repoPacks = [
      { path: 'packs/drone-starter/pack.json', text: manifest('CC0-1.0') },
      { path: 'packs/borrowed/pack.json', text: manifest('Freesound, ask author') },
    ];
    const errs = errors(checkRelease(input({ repoPacks })));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toContain('packs/borrowed/pack.json');
  });

  it('asks for credits next to a CC-BY pack', () => {
    const files = input().files.filter((f) => !f.path.endsWith('LICENSE.txt'));
    const findings = checkRelease(input({ files, contents: { [`${PACK}pack.json`]: manifest('CC-BY-4.0') } }));
    expect(errors(findings)).toEqual([]);
    expect(warnings(findings).join()).toContain('credits');
  });

  it('fails when pack.json names a file that is not in the tarball', () => {
    const files = input().files.filter((f) => !f.path.endsWith('gust-1.wav'));
    const errs = errors(checkRelease(input({ files })));
    expect(errs).toEqual([expect.stringContaining('gust-1.wav')]);
  });

  it('fails on a sound file outside any pack', () => {
    const files = [...input().files, { path: 'dist/player/assets/loop.mp3', size: 1000 }];
    const errs = errors(checkRelease(input({ files })));
    expect(errs).toEqual([expect.stringContaining('dist/player/assets/loop.mp3')]);
  });

  it('accepts a pack copied inside the player too', () => {
    const files = [
      ...input().files,
      { path: 'dist/player/packs/drone-starter/pack.json', size: 500 },
      { path: 'dist/player/packs/drone-starter/sub.wav', size: 50_000 },
      { path: 'dist/player/packs/drone-starter/layers/air.wav', size: 60_000 },
      { path: 'dist/player/packs/drone-starter/gust-1.wav', size: 20_000 },
    ];
    const contents = { 'dist/player/packs/drone-starter/pack.json': manifest('CC0-1.0') };
    expect(errors(checkRelease(input({ files, contents })))).toEqual([]);
  });

  it('warns above 10 MB and reports the size', () => {
    const findings = checkRelease(input({ size: 12_500_000 }));
    expect(warnings(findings)).toEqual([expect.stringContaining('12.5 MB')]);
    expect(findings.some((f) => f.level === 'info' && f.message.includes('dist/packs/'))).toBe(true);
  });

  it('needs version 1 or more and a README when publishing', () => {
    const files = input().files.filter((f) => f.path !== 'README.md');
    expect(errors(checkRelease(input({ version: '0.0.0', files })))).toEqual([]);
    const errs = errors(checkRelease(input({ version: '0.0.0', files, publish: true })));
    expect(errs).toEqual([expect.stringContaining('1.0.0'), expect.stringContaining('README.md')]);
  });

  it('reports files that appear twice', () => {
    const files = [
      { path: 'dist/packs/a/sub.wav', size: 50_000 },
      { path: 'dist/player/packs/a/sub.wav', size: 50_000 },
      { path: 'dist/packs/a/air.wav', size: 50_000 },
    ];
    const hash = (p: string) => (p.endsWith('sub.wav') ? 'same' : p);
    expect(duplicates(files, hash)).toEqual({ groups: [['dist/packs/a/sub.wav', 'dist/player/packs/a/sub.wav']], wasted: 50_000 });
  });
});

describe('pack files (T10 copy step)', () => {
  it('lists pack.json and every file it names', () => {
    const { files, problems } = packFiles(JSON.parse(manifest('CC0-1.0')));
    expect(problems).toEqual([]);
    expect(files.sort()).toEqual(['gust-1.wav', 'layers/air.wav', 'pack.json', 'sub.wav']);
  });

  it('rejects paths that leave the pack folder', () => {
    const bad = JSON.parse(manifest('CC0-1.0'));
    bad.layers[0].file = '../../secret.wav';
    bad.layers[1].file = '/etc/passwd';
    bad.oneshots['eda.burst'] = ['https://example.com/x.wav'];
    const { problems } = packFiles(bad);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain('inside the pack folder');
  });

  it('rejects a manifest that is not a pack', () => {
    expect(packFiles(null).problems).toEqual(['pack.json must be a JSON object.']);
    expect(packFiles({ format: 'other', layers: [] }).problems).toHaveLength(2);
  });
});

describe('the CDN script', () => {
  it('passes when it is plain ASCII', () => {
    const findings = checkRelease(input({ contents: { [CDN_SCRIPT]: 'var BlueprintSound=(()=>{/\\u266f/})();' } }));
    expect(errors(findings)).toEqual([]);
    expect(findings.some((f) => f.level === 'ok' && f.message.includes('plain ASCII'))).toBe(true);
  });

  it('fails on a raw BOM or sharp sign, which a page with no charset misreads', () => {
    const findings = checkRelease(input({ contents: { [CDN_SCRIPT]: 'x.replace(/^\uFEFF/,"");/[#\u266f]/' } }));
    expect(errors(findings)).toEqual([expect.stringContaining('U+FEFF, U+266F')]);
  });

  it('checks the Tone.js add-on script too', () => {
    const findings = checkRelease(input({ contents: { 'dist/tonejs.iife.js': 'var BlueprintSoundToneJs=(()=>{"\u2026"})();' } }));
    expect(errors(findings)).toEqual([expect.stringContaining('dist/tonejs.iife.js has non-ASCII text (U+2026)')]);
  });
});

describe('type declarations', () => {
  const INDEX = [
    "export * from './contracts.js';",
    "export * from './packs/index.js';",
    "export { schema, rangeOf } from './schema/index.js';",
  ].join('\n');
  const SCHEMA = "import schema from './bio-schema.json';\nimport type { SignalName } from '../contracts.js';\nexport { schema };";
  const typed = (extra: string[]) =>
    input({
      files: [
        ...REQUIRED_FILES.map((r) => ({ path: r.path, size: 100 })),
        { path: 'README.md', size: 100 },
        { path: `${PACK}sub.wav`, size: 50_000 },
        { path: `${PACK}layers/air.wav`, size: 60_000 },
        { path: `${PACK}gust-1.wav`, size: 20_000 },
        { path: 'dist/contracts.d.ts', size: 100 },
        { path: 'dist/schema/index.d.ts', size: 100 },
        ...extra.map((path) => ({ path, size: 100 })),
      ],
      contents: { 'dist/index.d.ts': INDEX, 'dist/schema/index.d.ts': SCHEMA },
    });

  it('finds imports, re-exports and import() types, and only relative ones', () => {
    const text = `${INDEX}\nimport type { X } from "../y.js";\nexport declare const a: import('./z.js').Z;\nimport { b } from 'uqr';`;
    expect(relativeImports(text).sort()).toEqual(['../y.js', './contracts.js', './packs/index.js', './schema/index.js', './z.js']);
  });

  it('looks for .d.ts next to a .js path, the JSON itself, or an index', () => {
    expect(declarationCandidates('dist/index.d.ts', './packs/index.js')).toEqual(['dist/packs/index.d.ts']);
    expect(declarationCandidates('dist/schema/index.d.ts', '../contracts.js')).toEqual(['dist/contracts.d.ts']);
    expect(declarationCandidates('dist/schema/index.d.ts', './bio-schema.json')).toEqual(['dist/schema/bio-schema.json']);
    expect(declarationCandidates('dist/index.d.ts', './scene')).toEqual(['dist/scene.d.ts', 'dist/scene/index.d.ts']);
  });

  it('passes when every declaration file is in the tarball', () => {
    const findings = checkRelease(typed(['dist/packs/index.d.ts', 'dist/schema/bio-schema.json']));
    expect(errors(findings)).toEqual([]);
    expect(findings.some((f) => f.level === 'ok' && f.message.includes('Type declarations are complete'))).toBe(true);
  });

  it('fails when a build step deleted dist/packs/index.d.ts next to the shipped pack', () => {
    const errs = errors(checkRelease(typed(['dist/schema/bio-schema.json'])));
    expect(errs).toEqual([expect.stringContaining('dist/index.d.ts imports ./packs/index.js, but dist/packs/index.d.ts is not in the tarball')]);
  });

  it('fails when the JSON behind the schema type is missing', () => {
    const errs = errors(checkRelease(typed(['dist/packs/index.d.ts'])));
    expect(errs).toEqual([expect.stringContaining('dist/schema/bio-schema.json')]);
  });
});
