#!/usr/bin/env node
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const clientPath = path.resolve(__dirname, '..', 'azure-devops-client.js');
const args = process.argv.slice(2);

if (args.length === 0) {
  console.error('Usage: node .github/skills/azure-devops-workitems/scripts/get-feature.js <id> [--out <path>]');
  process.exit(1);
}

const result = spawnSync(process.execPath, [clientPath, 'feature', ...args], { stdio: 'inherit' });
process.exit(result.status ?? 1);