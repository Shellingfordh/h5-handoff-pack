#!/usr/bin/env node
import path from 'node:path';
import { packFile } from '../src/pack.mjs';

function usage() {
  console.error(`Usage:
  node ./bin/h5-pack.mjs <input.html> [-o output.html]
  node ./bin/h5-pack.mjs <input.html> --in-place`);
}

const args = process.argv.slice(2);
if (!args.length || args.includes('-h') || args.includes('--help')) {
  usage();
  process.exit(args.length ? 0 : 1);
}

const inPlace = args.includes('--in-place');
const outFlag = args.indexOf('-o');
const input = args.find((arg, index) => !arg.startsWith('-') && args[index - 1] !== '-o');
if (!input) {
  usage();
  process.exit(1);
}

const output = inPlace
  ? input
  : (outFlag >= 0 ? args[outFlag + 1] : input.replace(/\.html?$/i, '') + '.packed.html');

if (!output) {
  usage();
  process.exit(1);
}

try {
  const result = packFile(input, output);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message || error);
  process.exit(1);
}
