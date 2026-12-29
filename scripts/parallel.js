#!/usr/bin/env node
// Запускает набор vitest в нескольких процессах: по числу ядер или TEST_SHARDS=n.
//   node scripts/parallel.js <config> [аргументы vitest]
'use strict';
const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const [config, ...args] = process.argv.slice(2);
const count = Number(process.env.TEST_SHARDS) || os.availableParallelism?.() || os.cpus().length;
const vitest = path.join(path.dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
let failed = 0;
for (let i = 0; i < count; i++) {
  spawn(process.execPath, [vitest, 'run', '-c', config, ...args], {
    stdio: 'inherit',
    env: { ...process.env, TEST_SHARD: `${i}/${count}` },
  }).on('exit', (code) => {
    if (code !== 0) failed++;
    process.exitCode = failed > 0 ? 1 : 0;
  });
}
