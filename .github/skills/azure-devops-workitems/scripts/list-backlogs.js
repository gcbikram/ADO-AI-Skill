#!/usr/bin/env node
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const clientPath = path.resolve(__dirname, '..', 'azure-devops-client.js');
const args = process.argv.slice(2);

const result = spawnSync(process.execPath, [clientPath, 'backlogs', ...args], { stdio: 'inherit' });
process.exit(result.status ?? 1);