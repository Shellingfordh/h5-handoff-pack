import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packFile, packHtml } from '../src/pack.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(root, '..', 'fixtures', 'demo.html');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h5-pack-'));
const output = path.join(tmp, 'nested', 'demo.packed.html');

const result = packFile(fixture, output);
const packed = fs.readFileSync(output, 'utf8');

assert.equal(result.outputPath, output);
assert.match(packed, /data-h5-handoff-pack/);
assert.equal(packed.includes('本地打包样例'), false);
assert.equal(packed.includes('function go'), false);
assert.equal(packed.includes('点我'), false);
assert.throws(() => packHtml(packed), /already packed/);

const jquery = packHtml(`<!DOCTYPE html><html><body><script>
function ping(){ return window.$ ? 'jq' : 'no'; }
</script></body></html>`);
assert.equal(jquery.rebuilt.includes('function ping'), true);

const modulePage = packHtml(`<!DOCTYPE html><html><body><script type="module">
import { x } from './x.js';
console.log(x);
</script></body></html>`);
assert.equal(modulePage.rebuilt.includes("from './x.js'"), true);

console.log('ok', { packedBytes: result.packedBytes, output });
