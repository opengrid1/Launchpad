#!/usr/bin/env node
/* Builds the Launchport site (brands/basepad/app) into a static folder for Vercel:
     node build/skypump-app.cjs dist/skypump            Launchport (Base)
     node build/skypump-app.cjs dist/cradle cradle      another brand laid over the same app (here Cradle, Ethereum)
   - the app's own files, with every ?v=__V__ replaced by a build stamp so browsers fetch the new copies
   - img/ from brands/basepad/img, peaks.js and motion.js from brands/basepad/public
   - the docs pages from app/docs as /docs-md/*.md (the /docs paths themselves are the app's routes)
   - the fork's contracts, tests and settings as /src/... with /src/files.json, for the source browser at /code
   - vercel.json: every path without a file extension serves index.html, so /explore or /coin/0x… load the app
   A brand (brands/<name>/brand.json) changes only what it names: its config.js replaces the app's, its img/ and
   public/ files are laid over Launchport's, its theme.css is appended to app.css, and its `replace` rules
   ([text, replacement] or [{ re, flags }, replacement], in order) rewrite the app's html, js, css and docs and the
   public scripts. `extra` lists the brand's own files copied to the site (its front page script, say), and `noApi`
   leaves the API functions out (a brand whose contracts are not deployed yet). */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), BASE = path.join(ROOT, 'brands', 'basepad'), APP = path.join(BASE, 'app');
const BRAND_NAME = process.argv[3] || '', BRAND = BRAND_NAME ? path.join(ROOT, 'brands', BRAND_NAME) : null;
const spec = BRAND ? JSON.parse(fs.readFileSync(path.join(BRAND, 'brand.json'), 'utf8')) : { name: 'Launchport', replace: [] };
const out = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'skypump'));
const V = Date.now().toString(36);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const copyDir = (a, b) => { fs.mkdirSync(b, { recursive: true }); for (const f of fs.readdirSync(a)) { const s = path.join(a, f), d = path.join(b, f); if (fs.statSync(s).isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d); } };
const hits = new Map();
const rewrite = (s) => { for (const [a, b] of spec.replace || []) { const re = typeof a === 'string' ? null : new RegExp(a.re, a.flags || 'g'), k = typeof a === 'string' ? a : a.re; const n = re ? (s.match(re) || []).length : s.split(a).length - 1; if (n) { hits.set(k, (hits.get(k) || 0) + n); s = re ? s.replace(re, b) : s.split(a).join(b); } } return s; };
const brandFile = (rel) => BRAND && fs.existsSync(path.join(BRAND, rel)) ? path.join(BRAND, rel) : null;

for (const f of ['index.html', 'app.css', 'config.js', 'data.js', 'core.js', 'views.js', 'docs.js', 'admin.js', 'chain.js']) {
  const own = f === 'config.js' && brandFile('config.js');
  let s = fs.readFileSync(own || path.join(APP, f), 'utf8');
  if (!own) s = rewrite(s);
  if (f === 'app.css' && brandFile('theme.css')) s += '\n/* brand: ' + spec.name + ' */\n' + fs.readFileSync(brandFile('theme.css'), 'utf8');
  s = s.replace(/__V__/g, V); fs.writeFileSync(path.join(out, f), s);
}
for (const f of spec.extra || []) fs.writeFileSync(path.join(out, f), fs.readFileSync(path.join(BRAND, f), 'utf8').replace(/__V__/g, V)); // the brand's own scripts (e.g. its front page)
for (const f of ['peaks.js', 'motion.js']) fs.writeFileSync(path.join(out, f), BRAND ? rewrite(fs.readFileSync(path.join(BASE, 'public', f), 'utf8')) : fs.readFileSync(path.join(BASE, 'public', f), 'utf8'));
copyDir(path.join(BASE, 'img'), path.join(out, 'img'));
if (brandFile('img')) copyDir(brandFile('img'), path.join(out, 'img'));
if (!spec.noDocs) copyDir(path.join(APP, 'docs'), path.join(out, 'docs-md')); // a brand with its own How it works page ships no docs pages
if (BRAND && !spec.noDocs) for (const f of fs.readdirSync(path.join(out, 'docs-md'))) { const p = path.join(out, 'docs-md', f); if (f.endsWith('.md') || f.endsWith('.json')) fs.writeFileSync(p, rewrite(fs.readFileSync(p, 'utf8'))); }
if (!spec.noApi) {
  copyDir(path.join(APP, 'api'), path.join(out, 'api')); // the API functions: /api/state (the index) and /api/launch-meta
  if (BRAND) for (const f of fs.readdirSync(path.join(out, 'api'))) { const p = path.join(out, 'api', f); if (f.endsWith('.js')) fs.writeFileSync(p, rewrite(fs.readFileSync(p, 'utf8'))); } // the brand's chain and contracts
  fs.copyFileSync(path.join(APP, 'package.json'), path.join(out, 'package.json'));
}

// the source browser's files
const SRC = path.join(ROOT, spec.contracts || 'duos-base'), files = []; // a brand with its own contracts names their folder
const add = (from, to, text) => { const d = path.join(out, 'src', to); fs.mkdirSync(path.dirname(d), { recursive: true }); if (text) fs.writeFileSync(d, rewrite(fs.readFileSync(from, 'utf8'))); else fs.copyFileSync(from, d); files.push({ path: to, size: fs.statSync(d).size }); };
if (brandFile('README.src.md')) add(brandFile('README.src.md'), 'README.md'); else add(path.join(APP, 'README.src.md'), 'README.md', !!BRAND); // a brand with its own contracts writes its own README
add(path.join(ROOT, 'duos-base', 'NOTICE.md'), 'NOTICE.md');
for (const f of fs.readdirSync(path.join(SRC, 'contracts', 'src')).filter((f) => f.endsWith('.sol'))) add(path.join(SRC, 'contracts', 'src', f), 'contracts/src/' + f);
for (const sub of ['', 'helpers']) { const dir = path.join(SRC, 'contracts', 'test', sub); if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sol'))) add(path.join(dir, f), 'contracts/test/' + (sub ? sub + '/' : '') + f); }
for (const f of ['foundry.toml', 'remappings.txt']) if (fs.existsSync(path.join(SRC, 'contracts', f))) add(path.join(SRC, 'contracts', f), 'contracts/' + f);
fs.writeFileSync(path.join(out, 'src', 'files.json'), JSON.stringify(files));

fs.writeFileSync(path.join(out, 'vercel.json'), JSON.stringify({
  cleanUrls: false,
  rewrites: [{ source: '/((?!api/)(?!.*\\.[a-zA-Z0-9]+$).*)', destination: '/index.html' }],
  headers: [{ source: '/src/(.*)\\.(sol|toml|txt)', headers: [{ key: 'content-type', value: 'text/plain; charset=utf-8' }] }],
}, null, 2));
const unused = (spec.replace || []).map(([a]) => (typeof a === 'string' ? a : a.re)).filter((k) => !hits.get(k));
if (unused.length) console.warn('rules that matched nothing (the app text changed?):\n  ' + unused.map((k) => k.slice(0, 70)).join('\n  '));
console.log(spec.name, 'site built in', path.relative(process.cwd(), out), '·', files.length, 'source files · stamp', V);
