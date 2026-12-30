#!/usr/bin/env node
import { setTimeout as delay } from 'node:timers/promises';
import { run } from './app.ts';

void run(process.argv.slice(2), {
  cwd: process.cwd(),
  fetch: globalThis.fetch,
  now: () => new Date(),
  sleep: async (ms) => {
    await delay(ms);
  },
  out: (line) => {
    process.stdout.write(`${line}\n`);
  },
  err: (line) => {
    process.stderr.write(`${line}\n`);
  },
}).then((code) => {
  process.exitCode = code;
});
