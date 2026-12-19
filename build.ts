// Builds the npm package: dist/esm/index.js (ESM, one file, `@capacitor/core` left to the app) and
// dist/types/ (the type declarations).
//
// Run by package.json's build script, from the package's folder.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

// The package's folder (or the exported tree's root, where this file is build.ts): the build runs from it.
const root = process.cwd();

rmSync(join(root, 'dist'), { recursive: true, force: true });
await build({
  entryPoints: [join(root, 'src/index.ts')],
  outfile: join(root, 'dist/esm/index.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  // iOS 15.1 and later: Safari 15's JavaScript.
  target: ['es2020', 'safari15'],
  external: ['@capacitor/core'],
  legalComments: 'none',
  sourcemap: false,
  minify: false,
  logLevel: 'warning',
});
execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.types.json')], { stdio: 'inherit' });
// The sources import with `.ts`; the declarations ship beside .js-less d.ts files, so they import `.js`.
const types = join(root, 'dist/types');
for (const name of readdirSync(types)) {
  if (!name.endsWith('.d.ts')) continue;
  const file = join(types, name);
  writeFileSync(file, readFileSync(file, 'utf8').replace(/(from\s+'\.\/[A-Za-z0-9_-]+)\.ts'/g, "$1.js'"));
}
console.log('built dist/esm/index.js and dist/types/');
