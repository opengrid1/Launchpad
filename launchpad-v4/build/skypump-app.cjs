#!/usr/bin/env node
/* Builds the Launchport site (brands/basepad/app) into a static folder for Vercel:
     node build/skypump-app.cjs dist/skypump
   - the app's own files, with every ?v=__V__ replaced by a build stamp so browsers fetch the new copies
   - img/ from brands/basepad/img, peaks.js and motion.js from brands/basepad/public
   - the docs pages from app/docs as /docs-md/*.md (the /docs paths themselves are the app's routes)
   - the fork's contracts, tests and settings as /src/... with /src/files.json, for the source browser at /code
   - vercel.json: every path without a file extension serves index.html, so /explore or /coin/0x… load the app */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), BRAND = path.join(ROOT, 'brands', 'basepad'), APP = path.join(BRAND, 'app');
const out = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'skypump'));
const V = Date.now().toString(36);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const copyDir = (a, b) => { fs.mkdirSync(b, { recursive: true }); for (const f of fs.readdirSync(a)) { const s = path.join(a, f), d = path.join(b, f); if (fs.statSync(s).isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d); } };

for (const f of ['index.html', 'app.css', 'config.js', 'data.js', 'core.js', 'views.js', 'docs.js', 'admin.js', 'chain.js']) {
  let s = fs.readFileSync(path.join(APP, f), 'utf8'); s = s.replace(/__V__/g, V); fs.writeFileSync(path.join(out, f), s);
}
for (const f of ['peaks.js', 'motion.js']) fs.copyFileSync(path.join(BRAND, 'public', f), path.join(out, f));
copyDir(path.join(BRAND, 'img'), path.join(out, 'img'));
copyDir(path.join(APP, 'docs'), path.join(out, 'docs-md'));
copyDir(path.join(APP, 'api'), path.join(out, 'api')); // the API functions: /api/state (the index) and /api/launch-meta
fs.copyFileSync(path.join(APP, 'package.json'), path.join(out, 'package.json'));

// the source browser's files
const SRC = path.join(ROOT, 'duos-base'), files = [];
const add = (from, to) => { const d = path.join(out, 'src', to); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(from, d); files.push({ path: to, size: fs.statSync(from).size }); };
add(path.join(APP, 'README.src.md'), 'README.md');
add(path.join(SRC, 'NOTICE.md'), 'NOTICE.md');
for (const f of fs.readdirSync(path.join(SRC, 'contracts', 'src')).filter((f) => f.endsWith('.sol'))) add(path.join(SRC, 'contracts', 'src', f), 'contracts/src/' + f);
for (const sub of ['', 'helpers']) { const dir = path.join(SRC, 'contracts', 'test', sub); for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sol'))) add(path.join(dir, f), 'contracts/test/' + (sub ? sub + '/' : '') + f); }
for (const f of ['foundry.toml', 'remappings.txt']) if (fs.existsSync(path.join(SRC, 'contracts', f))) add(path.join(SRC, 'contracts', f), 'contracts/' + f);
fs.writeFileSync(path.join(out, 'src', 'files.json'), JSON.stringify(files));

fs.writeFileSync(path.join(out, 'vercel.json'), JSON.stringify({
  cleanUrls: false,
  rewrites: [{ source: '/((?!api/)(?!.*\\.[a-zA-Z0-9]+$).*)', destination: '/index.html' }],
  headers: [{ source: '/src/(.*)\\.(sol|toml|txt)', headers: [{ key: 'content-type', value: 'text/plain; charset=utf-8' }] }],
}, null, 2));
console.log('Launchport site built in', path.relative(process.cwd(), out), '·', files.length, 'source files · stamp', V);
