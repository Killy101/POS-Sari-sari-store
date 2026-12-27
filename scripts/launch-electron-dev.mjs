import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronBinary = require('electron');

// Strip ELECTRON_RUN_AS_NODE so Electron always starts as a GUI desktop window.
const env = {
  ...process.env,
  VITE_DEV_SERVER_URL: process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173',
};
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(String(electronBinary), ['.'], {
  stdio: 'inherit',
  env,
});

child.on('close', (code) => {
  process.exit(code ?? 0);
});
