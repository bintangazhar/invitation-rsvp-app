// Runs before every deploy (npm run deploy). Gives the site a build id derived from the files' content, so nothing is bumped by hand:
//  - index.html gets ?v=<id> on styles.css, app.js and the vendor scripts, so a phone never keeps an old copy of them;
//  - public/version.json holds the same id; open pages compare it with their own (see "auto-update" in app.js) and reload.
// The id only changes when a file really changed, so deploying twice with the same files changes nothing.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pub = fileURLToPath(new URL('../public/', import.meta.url));
const read = f => readFileSync(pub + f, 'utf8');
const ASSETS = ['styles.css', 'app.js', 'vendor/qrcode.js', 'vendor/jsqr.js'];

let html = read('index.html');
// the html is part of the id too, but with its own ?v= stripped, otherwise stamping would change the thing being hashed
const stripV = s => s.replace(/(\.(?:css|js))\?v=[\w.-]*/g, '$1');
const hash = createHash('sha256');
hash.update(stripV(html));
for (const f of ASSETS) hash.update(f + '\0' + read(f));
const id = hash.digest('hex').slice(0, 10);

html = stripV(html);
for (const f of ASSETS) {
  const re = new RegExp(`((?:href|src)="${f.replace(/[./]/g, '\\$&')})"`);
  if (re.test(html)) html = html.replace(re, `$1?v=${id}"`);
}
writeFileSync(pub + 'index.html', html);
writeFileSync(pub + 'version.json', JSON.stringify({ v: id }) + '\n');
console.log('build id', id);
