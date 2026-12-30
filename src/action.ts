import { setTimeout as delay } from 'node:timers/promises';
import { runAction } from './actions/github.ts';

runAction({
  env: process.env,
  fetch: globalThis.fetch,
  now: () => new Date(),
  sleep: async (ms) => {
    await delay(ms);
  },
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
}).then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    // Node would exit with 1, which means "review needed".
    process.stdout.write('error: unexpected failure\n');
    process.exitCode = 2;
  },
);
