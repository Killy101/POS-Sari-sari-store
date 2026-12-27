import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const sharedConfig = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  tsconfig: path.join(rootDir, 'tsconfig.electron.json'),
  external: ['electron', 'node:sqlite'],
  sourcemap: process.env.NODE_ENV === 'development',
};

await Promise.all([
  build({
    ...sharedConfig,
    entryPoints: [path.join(rootDir, 'electron/main.ts')],
    outfile: path.join(rootDir, 'dist-electron/main.cjs'),
  }),
  build({
    ...sharedConfig,
    entryPoints: [path.join(rootDir, 'electron/preload.ts')],
    outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
  }),
]);

console.log('Electron main and preload bundles built cleanly.');
