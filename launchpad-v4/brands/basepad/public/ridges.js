/* Ridgeline art for the Base launchpad: rows of mountain profiles in cyan light, nearer rows hiding farther ones,
   drawn into every <canvas class="ridges"> the pages render, and redrawn when the canvas changes size. It also stands
   in for the Kinex front-end's own art (window.ART.ripples and waves), so its dark panels get ridges too. */
(function () {
  const seeded = (seed) => { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
  function draw(cv) {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement), bg = (css.getPropertyValue('--bg') || '#05090b').trim();
    const rnd = seeded(Number(cv.dataset.seed || 11)), ph = [...Array(6)].map(() => rnd() * 6.28);
    const ridge = (x, r) => { let v = 0; for (let k = 1; k <= 5; k++) v += Math.sin(x * (2.6 / Math.max(w, 600)) * k * 1.7 + ph[k] + r * 0.9 * k) / (k * 1.15); return v; };
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const sun = g.createRadialGradient(w * 0.62, h * 0.2, 0, w * 0.62, h * 0.2, Math.max(w, h) * 0.45);
    sun.addColorStop(0, 'rgba(90,215,255,.20)'); sun.addColorStop(1, 'rgba(90,215,255,0)'); g.fillStyle = sun; g.fillRect(0, 0, w, h);
    const rows = Math.max(18, Math.min(48, Math.round(h / 12))), top = h * 0.16;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1), base = top + t * (h - top) * 1.05, amp = h * (0.05 + t * 0.17);
      const pts = [];
      for (let x = 0; x <= w + 5; x += 5) { const env = 0.3 + 0.7 * Math.sin(Math.min(1, x / w) * Math.PI * 0.82 + 0.22); pts.push([x, base - Math.max(0, ridge(x, r) + 0.9) * amp * env]); }
      // the row hides the rows behind it, and only its profile is stroked (not the sides it is closed with)
      g.beginPath(); g.moveTo(0, h); for (const [x, y] of pts) g.lineTo(x, y); g.lineTo(w + 5, h); g.closePath(); g.fillStyle = bg; g.fill();
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.strokeStyle = 'rgba(110,220,255,' + (0.1 + 0.5 * Math.pow(1 - t, 1.4)).toFixed(3) + ')'; g.lineWidth = 1.1; g.stroke();
    }
    const mist = g.createLinearGradient(0, 0, 0, h); mist.addColorStop(0, 'rgba(5,9,11,.15)'); mist.addColorStop(0.6, 'rgba(5,9,11,0)'); mist.addColorStop(1, 'rgba(5,9,11,.7)');
    g.fillStyle = mist; g.fillRect(0, 0, w, h);
    cv.dataset.drawn = w + 'x' + h;
  }
  const sweep = () => document.querySelectorAll('canvas.ridges').forEach((cv) => { if (cv.dataset.drawn !== cv.clientWidth + 'x' + cv.clientHeight) draw(cv); });
  let queued = false; const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; sweep(); }); };
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', later);
  document.addEventListener('DOMContentLoaded', later);
  // the Kinex art functions draw ridges here instead (art.js loads first and this replaces its two pictures)
  let n = 0; const canvas = () => `<canvas class="ridges" data-seed="${(n++ % 7) * 13 + 5}" aria-hidden="true"></canvas>`;
  if (window.ART) { window.ART.ripples = canvas; window.ART.waves = canvas; }
})();
