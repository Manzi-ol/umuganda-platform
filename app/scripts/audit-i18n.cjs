const fs = require('fs');
const path = require('path');

const src = fs.readFileSync('src/lib/i18n.ts', 'utf8');
const rwStart = src.indexOf('const rw');
const frStart = src.indexOf('const fr');
const dictStart = src.indexOf('const DICTS');
const block = (a, b) => src.slice(a, b);

function keys(s) {
  const out = new Set();
  const re = /^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|([A-Za-z_$][\w$]*))\s*:/gm;
  let m;
  while ((m = re.exec(s))) out.add((m[1] ?? m[2] ?? m[3]).replace(/\\'/g, "'").replace(/\\"/g, '"'));
  return out;
}

const rw = keys(block(rwStart, frStart));
const fr = keys(block(frStart, dictStart));

function walk(dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(p));
    else if (/\.(tsx|ts)$/.test(e.name) && !p.includes('i18n.ts')) out.push(p);
  }
  return out;
}

const used = new Set();
for (const f of walk('src')) {
  const s = fs.readFileSync(f, 'utf8');
  const re = /(?<![\w$.])t\(\s*'((?:[^'\\]|\\.)*)'/g;
  const re2 = /(?<![\w$.])t\(\s*"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(s))) used.add(m[1].replace(/\\'/g, "'"));
  while ((m = re2.exec(s))) used.add(m[1].replace(/\\"/g, '"'));
}

const missingRw = [...used].filter((k) => !rw.has(k)).sort();
const missingFr = [...used].filter((k) => !fr.has(k)).sort();

console.log('rw', rw.size, 'fr', fr.size, 'used', used.size);
console.log('\n--- missing rw (' + missingRw.length + ')');
console.log(missingRw.map((k) => JSON.stringify(k)).join('\n'));
console.log('\n--- missing fr (' + missingFr.length + ')');
console.log(missingFr.map((k) => JSON.stringify(k)).join('\n'));
