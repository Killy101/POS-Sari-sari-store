import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-test-bundle-'));
const outFile = path.join(outDir, 'sqlite-pos.test.cjs');

try {
  await build({
    entryPoints: [path.join(rootDir, 'tests/sqlite-pos.test.ts')],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    tsconfig: path.join(rootDir, 'tsconfig.electron.json'),
    external: ['node:sqlite', 'node:test', 'node:assert/strict'],
    sourcemap: false,
  });

  const result = spawnSync(process.execPath, ['--test', outFile], {
    stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
