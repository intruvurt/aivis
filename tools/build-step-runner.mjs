#!/usr/bin/env node
import { spawn } from 'node:child_process';

const [, , stepName, ...cmdParts] = process.argv;
if (!stepName || cmdParts.length === 0) {
  console.error('Usage: node tools/build-step-runner.mjs <step-name> <command...>');
  process.exit(1);
}

const now = () => new Date().toISOString();
const SILENCE_MS = 15_000;

console.log(`[build][${now()}] ${stepName}:start`);

const child = spawn(cmdParts[0], cmdParts.slice(1), {
  stdio: 'inherit',
  shell: true,
  env: process.env,
});

let lastOutputAt = Date.now();
const silenceTimer = setInterval(() => {
  const silentFor = Date.now() - lastOutputAt;
  if (silentFor >= SILENCE_MS) {
    console.warn(`[build][${now()}] ${stepName}:warning: no logs for ${Math.floor(silentFor / 1000)}s`);
    lastOutputAt = Date.now();
  }
}, 5_000);

const bump = () => {
  lastOutputAt = Date.now();
};
process.stdin.on('data', bump);
child.on('spawn', bump);
child.on('error', (error) => {
  clearInterval(silenceTimer);
  console.error(`[build][${now()}] ${stepName}:error:${error.message}`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  clearInterval(silenceTimer);
  if (signal) {
    console.error(`[build][${now()}] ${stepName}:end:signal=${signal}`);
    process.exit(1);
  }
  if (code === 0) {
    console.log(`[build][${now()}] ${stepName}:end:ok`);
    process.exit(0);
  }
  console.error(`[build][${now()}] ${stepName}:end:fail:${code}`);
  process.exit(code ?? 1);
});
