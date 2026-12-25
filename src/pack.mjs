import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const PACK_MARK = 'data-h5-handoff-pack';

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function xorBytes(buf, key) {
  const out = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i++) out[i] = buf[i] ^ key[i % key.length];
  return out;
}

function isRemoteOrSpecial(ref) {
  return !ref || /^(https?:|data:|blob:|mailto:|javascript:|tel:|#|\/\/)/i.test(ref.trim());
}

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return {
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
  }[ext] || 'application/octet-stream';
}

function resolveLocal(baseDir, ref) {
  const clean = ref.split('#')[0].split('?')[0];
  if (!clean || isRemoteOrSpecial(clean)) return null;
  const resolved = path.resolve(baseDir, clean);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
  return resolved;
}

function toDataUri(filePath) {
  const buf = fs.readFileSync(filePath);
  return `data:${mimeFor(filePath)};base64,${buf.toString('base64')}`;
}

function rewriteCssUrls(css, cssDir) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (all, quote, ref) => {
    const local = resolveLocal(cssDir, ref.trim());
    if (!local) return all;
    return `url("${toDataUri(local)}")`;
  });
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[2] ?? match[3] ?? match[4] ?? '') : '';
}

function inlineLocalAssets(html, baseDir) {
  let out = html.replace(/<link\b[^>]*>/gi, (tag) => {
    const rel = attr(tag, 'rel').toLowerCase();
    const href = attr(tag, 'href');
    if (!rel.split(/\s+/).includes('stylesheet')) return tag;
    const local = resolveLocal(baseDir, href);
    if (!local) return tag;
    const css = rewriteCssUrls(fs.readFileSync(local, 'utf8'), path.dirname(local));
    return `<style>\n${css}\n</style>`;
  });

  out = out.replace(/<script\b([^>]*)>\s*<\/script>/gi, (all, rawAttrs) => {
    const src = attr(`<script ${rawAttrs}>`, 'src');
    const local = resolveLocal(baseDir, src);
    if (!local) return all;
    const code = fs.readFileSync(local, 'utf8');
    const kept = rawAttrs.replace(/\ssrc\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/i, '');
    return `<script${kept}>\n${code}\n</script>`;
  });

  out = out.replace(/<(img|source|audio|video)\b[^>]*>/gi, (tag) => {
    return tag.replace(/\b(src|poster)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (all, name, _q, d, s, bare) => {
      const ref = d ?? s ?? bare ?? '';
      const local = resolveLocal(baseDir, ref);
      if (!local) return all;
      return `${name}="${toDataUri(local)}"`;
    });
  });

  return out;
}

function protectDollarHelpers(code) {
  const declaresAll = /(?:^|[^\w$])(?:const|let|var|function)\s+\$\$(?![\w$])/.test(code);
  const declaresOne = /(?:^|[^\w$])(?:const|let|var|function)\s+\$(?![\w$])/.test(code);
  let out = code;
  if (declaresAll) out = out.replace(/(?<![\w$])\$\$(?![\w$])/g, '__h5pkgQueryAll');
  if (declaresOne) out = out.replace(/(?<![\w$])\$(?![\w${])/g, '__h5pkgQuery');
  return out;
}

function obfuscate(code) {
  const JavaScriptObfuscator = require('javascript-obfuscator');
  return JavaScriptObfuscator.obfuscate(code, {
    compact: true,
    controlFlowFlattening: false,
    deadCodeInjection: false,
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    reservedNames: ['^\\$$', '^\\$\\$$'],
    selfDefending: false,
    debugProtection: false,
    disableConsoleOutput: false,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 1,
    stringArrayRotate: true,
    stringArrayShuffle: true,
    splitStrings: true,
    splitStringsChunkLength: 10,
    transformObjectKeys: false,
    unicodeEscapeSequence: false,
    target: 'browser',
  }).getObfuscatedCode();
}

function shouldObfuscateScript(openTag, code) {
  if (!code.trim()) return false;
  const type = attr(openTag, 'type').toLowerCase();
  if (!type || type === 'text/javascript' || type === 'application/javascript') return true;
  return false;
}

function obfuscateInlineScripts(html) {
  return html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (all, rawAttrs, code) => {
    const openTag = `<script${rawAttrs}>`;
    if (/\bsrc\s*=/i.test(rawAttrs)) return all;
    if (!shouldObfuscateScript(openTag, code)) return all;
    const prepared = protectDollarHelpers(code);
    const obfuscated = obfuscate(prepared);
    try {
      // Classic scripts only. Module scripts can use import/export.
      if (attr(openTag, 'type').toLowerCase() !== 'module') new Function(obfuscated);
    } catch (error) {
      throw new Error('Obfuscated script failed syntax check: ' + error.message);
    }
    return `<script${rawAttrs}>\n${obfuscated}\n</script>`;
  });
}

function extractTitle(html) {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return match ? match[1].trim() : 'H5';
}

function extractAttr(html, tag, name, fallback) {
  const block = html.match(new RegExp(`<${tag}\\b[^>]*>`, 'i'));
  if (!block) return fallback;
  return attr(block[0], name) || fallback;
}

function loaderSource({ payloadId, keyLiteral, digest }) {
  return `
(function(){
  function fail(){
    try { document.body.textContent = '页面无法打开'; } catch (e) {}
  }
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var mathPow = Math.pow, maxWord = mathPow(2, 32), result = '', words = [], asciiBitLength = ascii.length * 8;
    var hash = sha256.h = sha256.h || [], k = sha256.k = sha256.k || [], primeCounter = k.length;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (var i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\\x80';
    while (ascii.length % 64 - 56) ascii += '\\x00';
    for (i = 0; i < ascii.length; i++) {
      var j = ascii.charCodeAt(i);
      if (j >> 8) return;
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = asciiBitLength;
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash.slice(0);
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7]
          + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        var temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? 0 : '') + b.toString(16);
      }
    }
    return result;
  }
  try {
    var node = document.getElementById('${payloadId}');
    if (!node) return fail();
    var b64 = String(node.textContent || '').replace(/\\s+/g, '');
    var bin = atob(b64);
    var key = ${keyLiteral};
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) ^ key[i % key.length];
    var html = new TextDecoder('utf-8').decode(bytes);
    var utf8 = unescape(encodeURIComponent(html));
    if (sha256(utf8) !== '${digest}') return fail();
    var parsed = new DOMParser().parseFromString(html, 'text/html');
    document.replaceChild(document.importNode(parsed.documentElement, true), document.documentElement);
    var scripts = Array.prototype.slice.call(document.querySelectorAll('script'));
    for (var s = 0; s < scripts.length; s++) {
      var old = scripts[s];
      var next = document.createElement('script');
      for (var a = 0; a < old.attributes.length; a++) next.setAttribute(old.attributes[a].name, old.attributes[a].value);
      next.textContent = old.textContent;
      old.parentNode.replaceChild(next, old);
    }
  } catch (e) {
    fail();
  }
})();
`;
}

export function packHtml(source, { baseDir = process.cwd() } = {}) {
  if (source.includes(PACK_MARK)) {
    throw new Error('This file is already packed. Pack the original H5 instead.');
  }
  const inlined = inlineLocalAssets(source, baseDir);
  const rebuilt = obfuscateInlineScripts(inlined);
  const key = crypto.randomBytes(24);
  const payload = xorBytes(Buffer.from(rebuilt, 'utf8'), key).toString('base64');
  const digest = sha256Hex(rebuilt);
  const payloadId = 'p' + crypto.randomBytes(6).toString('hex');
  const loader = obfuscate(loaderSource({
    payloadId,
    keyLiteral: JSON.stringify([...key]),
    digest,
  }));
  const lang = extractAttr(rebuilt, 'html', 'lang', 'zh-CN');
  const title = extractTitle(rebuilt).replace(/[<>&]/g, '');
  const viewport = extractAttr(rebuilt, 'meta', 'content', '');
  const viewportTag = /name=["']viewport["']/i.test(rebuilt)
    ? `<meta name="viewport" content="${(rebuilt.match(/<meta[^>]*name=["']viewport["'][^>]*>/i) || [''])[0].match(/content=["']([^"']*)["']/i)?.[1] || 'width=device-width,initial-scale=1'}">`
    : '<meta name="viewport" content="width=device-width,initial-scale=1">';
  void viewport;

  const packed = `<!DOCTYPE html>
<html lang="${lang}" ${PACK_MARK}="1">
<head>
<meta charset="UTF-8">
${viewportTag}
<title>${title}</title>
</head>
<body>
<script type="text/plain" id="${payloadId}">${payload}</script>
<script>${loader}</script>
</body>
</html>
`;
  return { packed, rebuilt, digest };
}

export function packFile(inputPath, outputPath) {
  const absIn = path.resolve(inputPath);
  const source = fs.readFileSync(absIn, 'utf8');
  const result = packHtml(source, { baseDir: path.dirname(absIn) });
  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, result.packed);
  return {
    inputPath: absIn,
    outputPath: path.resolve(outputPath),
    sourceBytes: Buffer.byteLength(source),
    packedBytes: Buffer.byteLength(result.packed),
  };
}
