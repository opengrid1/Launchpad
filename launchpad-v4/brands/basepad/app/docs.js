/* Launchport Docs (/docs/<page>) and the source browser (/code/<file>). The docs pages are Markdown files served from
   /docs-md/<page>.md with their sidebar in /docs-md/nav.json; the source browser lists /src/files.json and shows each
   file from /src/<path>. Both have their own shell, as the Duos docs and source pages do. */
(function () {
  const C = window.CFG, U = window.UI, { $, $$, esc, I } = U, B = C.brand;
  const md = (s) => window.marked ? window.marked.parse(s, { mangle: false, headerIds: false }) : '<pre>' + esc(s) + '</pre>';
  const fixLinks = (h) => h.replace(/href="#\//g, 'href="/');
  let NAV = null;
  const navFlat = () => NAV ? NAV.flatMap((g) => g.items) : [];

  const DOCS = {
    slug: 'index',
    page(slug) {
      DOCS.slug = slug;
      return `<header class="dh"><div class="dhl"><button class="dmenu" id="d-menu" aria-label="Menu"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button><a class="brand" href="/docs"><img src="/img/logo.svg?v=3" alt=""><span>${esc(B)}</span><em>Docs</em></a></div>
        <nav><a href="/pairs">Pairs</a><a href="/explore">Explore</a><a href="${esc(C.x || '#')}" ${C.x ? 'target="_blank" rel="noopener"' : ''}>X</a><a class="btn pri" href="/launch">Launch a coin</a></nav></header>
        <div class="dwrap"><div class="dscrim" id="d-scrim"></div><aside class="dside" id="d-side"></aside><article class="doc" id="d-doc"><p class="mute">Loading…</p></article></div>`;
    },
    async after() {
      try { if (!NAV) NAV = await (await fetch('/docs-md/nav.json')).json(); } catch (e) { NAV = []; }
      const slug = DOCS.slug;
      $('#d-side').innerHTML = NAV.map((g) => `<div class="dg"><h5>${esc(g.group)}</h5>${g.items.map(([s, t]) => `<a href="/docs${s === 'index' ? '' : '/' + s}" class="${s === slug ? 'on' : ''}">${esc(t)}</a>`).join('')}</div>`).join('') + `<a class="back" href="/">Back to the site</a>`;
      const close = () => document.body.classList.remove('dopen');
      $('#d-menu').onclick = () => document.body.classList.toggle('dopen'); $('#d-scrim').onclick = close; $$('#d-side a').forEach((a) => a.addEventListener('click', close)); close();
      let text = '';
      try { const r = await fetch('/docs-md/' + slug + '.md'); if (!r.ok) throw new Error(); text = await r.text(); } catch (e) { text = '# Not found\n\nThis page does not exist. [Back to the introduction](#/docs)'; }
      let html = fixLinks(md(text));
      if (slug === 'index') html = html.replace(/(<\/p>)/, '$1<div class="dart"><canvas class="peaks" data-seed="31" aria-hidden="true"></canvas></div>');
      const flat = navFlat(), i = flat.findIndex(([s]) => s === slug), prev = flat[i - 1], next = flat[i + 1];
      const link = (x, label, cls) => x ? `<a class="pnl ${cls}" href="/docs${x[0] === 'index' ? '' : '/' + x[0]}"><small>${label}</small><b>${esc(x[1])}</b></a>` : '<span></span>';
      $('#d-doc').innerHTML = html + `<nav class="pnav">${link(prev, 'Previous', 'l')}${link(next, 'Next', 'r')}</nav>`;
      $$('#d-doc table').forEach((t) => { const w = document.createElement('div'); w.className = 'tw'; t.parentNode.insertBefore(w, t); w.appendChild(t); });
      const h1 = $('#d-doc h1'); document.title = (h1 ? h1.textContent + ' · ' : '') + B + ' Docs';
      window.scrollTo(0, 0);
    },
  };

  // ---- the source browser
  let FILES = null;
  const CODE = {
    path: '',
    page(path) {
      CODE.path = path || 'README.md';
      return `<header class="ch2"><a class="brand" href="/"><img src="/img/logo.svg?v=3" alt=""><span>${esc(B)}</span><em>source</em></a>
        <label class="goto">${I.search}<input id="k-q" placeholder="Go to file" autocomplete="off"><kbd>Ctrl P</kbd></label>
        <div class="chr"><span class="chip">${C.live ? 'Verified on ' + esc(C.chain.explorerName) : 'Not deployed yet'}</span></div></header>
        <div class="kwrap"><aside class="ktree" id="k-tree"><div class="kth"><b>Explorer</b></div><div id="k-list"></div></aside>
        <section class="kview"><div class="ktabs" id="k-tabs"></div><div class="kbar" id="k-bar"></div><div class="kbody" id="k-body"></div></section></div>
        <footer class="kst"><span>${C.live ? '✓ Contracts verified' : 'Contracts not deployed yet'}</span><span>Base · chain ${C.chain.id}</span><span class="r" id="k-meta"></span></footer>`;
    },
    async after() {
      document.title = 'Source · ' + B;
      try { if (!FILES) FILES = await (await fetch('/src/files.json')).json(); } catch (e) { FILES = []; }
      const tree = {};
      for (const f of FILES) { const parts = f.path.split('/'); let n = tree; parts.forEach((p, i) => { if (i === parts.length - 1) n[p] = f; else n = n[p + '/'] = n[p + '/'] || {}; }); }
      const icon = (name) => name.endsWith('.sol') ? '<i class="fi sol">◆</i>' : name.endsWith('.md') ? '<i class="fi md">M↓</i>' : name.endsWith('.json') ? '<i class="fi js">{}</i>' : '<i class="fi">≡</i>';
      const draw = (n, depth, q) => Object.keys(n).sort((a, b) => (b.endsWith('/') - a.endsWith('/')) || a.localeCompare(b)).map((k) => {
        if (k.endsWith('/')) { const inner = draw(n[k], depth + 1, q); return inner ? `<div class="kdir" style="--d:${depth}"><span>▾ 📁 ${esc(k.slice(0, -1))}</span></div>${inner}` : ''; }
        const f = n[k]; if (q && !f.path.toLowerCase().includes(q)) return '';
        return `<a class="kf ${f.path === CODE.path ? 'on' : ''}" style="--d:${depth}" href="/code/${f.path}">${icon(k)}<span>${esc(k)}</span></a>`;
      }).join('');
      const paintTree = () => { $('#k-list').innerHTML = `<div class="kdir" style="--d:0"><span>▾ launchport</span><em>${FILES.length} files</em></div>` + draw(tree, 1, ($('#k-q').value || '').trim().toLowerCase()); };
      paintTree(); $('#k-q').oninput = paintTree;
      document.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && document.body.className === 'code') { e.preventDefault(); $('#k-q').focus(); } };
      const f = FILES.find((x) => x.path === CODE.path) || FILES.find((x) => x.path === 'README.md');
      if (!f) { $('#k-body').innerHTML = '<p class="mute pad">No files.</p>'; return; }
      CODE.path = f.path; paintTree();
      const name = f.path.split('/').pop(), isMd = name.endsWith('.md');
      let text = ''; try { text = await (await fetch('/src/' + f.path)).text(); } catch (e) { text = ''; }
      let mode = isMd ? 'preview' : 'source';
      $('#k-tabs').innerHTML = `<span class="kt on">${icon(name)}${esc(name)}</span>`;
      const paint = () => {
        $('#k-bar').innerHTML = `<span class="kp">${esc(f.path)}</span><span class="kbtns">${isMd ? `<button data-m="preview" class="${mode === 'preview' ? 'on' : ''}">Preview</button><button data-m="source" class="${mode === 'source' ? 'on' : ''}">Source</button>` : ''}<button id="k-copy">${I.copy} Copy</button><a href="/src/${f.path}" target="_blank" rel="noopener">Raw</a><a href="/src/${f.path}" download="${esc(name)}">Download</a></span>`;
        $('#k-body').innerHTML = mode === 'preview' ? `<div class="kmd doc">${fixLinks(md(text))}</div>` : `<pre class="ksrc">${text.split('\n').map((l, i) => `<span class="ln">${i + 1}</span>${esc(l) || ' '}`).join('\n')}</pre>`;
        $$('#k-bar [data-m]').forEach((b) => b.onclick = () => { mode = b.dataset.m; paint(); });
        $('#k-copy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(text); U.toast('Copied'); };
      };
      paint();
      $('#k-meta').textContent = `${text.split('\n').length} lines · ${(text.length / 1024).toFixed(1)} KB · ${isMd ? 'Markdown' : name.endsWith('.sol') ? 'Solidity 0.8.26' : 'Text'}`;
    },
  };
  window.DOCS = DOCS; window.CODE = CODE;
})();
