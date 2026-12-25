#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { packFile } from '../src/pack.mjs';

function usage() {
  console.error(`用法:
  h5-pack <页面.html>
  h5-pack <页面.html> -o <输出.html>
  h5-pack <页面.html> --in-place

不写 -o 时，在原文件旁边生成 <名字>.packed.html，不改原文件。`);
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

const absIn = path.resolve(input);
if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
  console.error(`找不到文件: ${input}`);
  process.exit(1);
}
if (!/\.html?$/i.test(absIn)) {
  console.error('请传入 .html 文件');
  process.exit(1);
}

const output = inPlace
  ? absIn
  : (outFlag >= 0 ? args[outFlag + 1] : absIn.replace(/\.html?$/i, '') + '.packed.html');

if (!output) {
  usage();
  process.exit(1);
}

try {
  const result = packFile(absIn, output);
  console.log(`已打包: ${result.outputPath}`);
} catch (error) {
  console.error(error.message || error);
  process.exit(1);
}
