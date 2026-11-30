/* Hero art for the Base launchpad: a range of shaded peaks in cool light, drawn into every <canvas class="peaks">.
   Far ranges are pale and soft, near ones dark with a bright rim where the light from the upper right catches the
   faces turned toward it; mist settles in the valleys and a fine grain sits over everything. Redrawn on resize. */
(function () {
  const seeded = (seed) => { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a == null ? 1 : a})`;
  function draw(cv) {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rnd = seeded(Number(cv.dataset.seed || 7));
    const BG = [4, 7, 9], SKY = [14, 38, 48], LIT = [176, 236, 255], SHADE = [6, 16, 22], MIST = [40, 92, 112];
    // the sky: dark, lifting toward a glow behind the highest peak
    const sx = w * 0.7, sy = h * 0.32;
    g.fillStyle = rgb(BG); g.fillRect(0, 0, w, h);
    const glow = g.createRadialGradient(sx, sy, 0, sx, sy, Math.max(w, h) * 0.6);
    glow.addColorStop(0, rgb(SKY, 0.95)); glow.addColorStop(0.45, rgb(SKY, 0.35)); glow.addColorStop(1, rgb(SKY, 0));
    g.fillStyle = glow; g.fillRect(0, 0, w, h);
    // a profile: a few sharp ridges (folded sines) at falling scales, under an envelope that rises to the right
    const prof = (layer) => {
      const oct = [...Array(5)].map((_, k) => ({ f: (0.9 + rnd() * 0.5) * Math.pow(2.05, k) / Math.max(w, 700), p: rnd() * 100, a: Math.pow(0.5, k) }));
      const peakX = w * (0.6 + 0.22 * rnd()), base = h * (0.4 + layer * 0.14), amp = h * (0.5 - layer * 0.08);
      const ys = new Float32Array(w + 2);
      for (let x = 0; x <= w + 1; x++) {
        let v = 0; for (const o of oct) v += (1 - Math.abs(Math.sin(x * o.f * 3.1 + o.p))) * o.a;
        const env = Math.exp(-Math.pow((x - peakX) / (w * (0.32 + layer * 0.08)), 2));
        ys[x] = base + amp * 0.55 - amp * (0.25 + 0.75 * env) * (v / 1.6);
      }
      return ys;
    };
    // value noise, and ridged sums of it: the gullies and spurs on the faces
    const P = new Uint8Array(512); { const r2 = seeded(Number(cv.dataset.seed || 7) * 31 + 5); const q = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = (r2() * (i + 1)) | 0; [q[i], q[j]] = [q[j], q[i]]; } for (let i = 0; i < 512; i++) P[i] = q[i & 255]; }
    const fade = (t) => t * t * (3 - 2 * t);
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, a = P[(P[xi & 255] + yi) & 511] / 255, b = P[(P[(xi + 1) & 255] + yi) & 511] / 255, c = P[(P[xi & 255] + yi + 1) & 511] / 255, d = P[(P[(xi + 1) & 255] + yi + 1) & 511] / 255, u = fade(xf), v = fade(yf); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
    const ridged = (x, y) => { let s = 0, a = 0.5, f = 1; for (let k = 0; k < 5; k++) { s += a * (1 - Math.abs(vn(x * f, y * f) * 2 - 1)) ** 2; a *= 0.5; f *= 2.03; } return s; };
    // drawn at a lower resolution and scaled up: the shading is soft, and the grain added after keeps it crisp
    const sc = Math.min(1, 900 / w), W = Math.ceil(w * sc), H = Math.ceil(h * sc);
    const img = g.getImageData(0, 0, 1, 1), buf = new Uint8ClampedArray(W * H * 4);
    { const off = document.createElement('canvas'); off.width = W; off.height = H; const og = off.getContext('2d'); og.drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, W, H); buf.set(og.getImageData(0, 0, W, H).data); }
    void img;
    const LX = 0.72, LY = -0.38, LZ = 0.58, layers = 4;
    for (let L = 0; L < layers; L++) {
      const ys = prof(L), near = L / (layers - 1), haze = 1 - near;
      const lit = mix(LIT, SKY, haze * 0.38), shade = mix(SHADE, SKY, haze * 0.55), deep = mix(SHADE, BG, 0.3 + near * 0.5);
      const yat = (X) => ys[Math.max(0, Math.min(w, Math.round(X / sc)))];
      const Z = (X, Y) => { const d = (Y / sc - yat(X)) / h; return -d * 2.2 + 0.09 * ridged(X / sc * 0.011 + d * 3.1, Y / sc * 0.006 + L * 7.3) * Math.min(1, d * 14 + 0.25); };
      for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
        const top = yat(X); if (Y / sc < top) continue;
        const gx = (Z(X + 1, Y) - Z(X - 1, Y)) * w, gy = (Z(X, Y + 1) - Z(X, Y - 1)) * h;
        const nl = Math.hypot(gx, gy, 1.4), dot = Math.max(0, (-gx * LX - gy * LY + 1.4 * LZ) / nl);
        const depth = Math.min(1, (Y / sc - top) / (h * 0.55));
        const c = mix(mix(shade, lit, Math.min(1, Math.pow(dot, 1.7) * 1.25)), deep, Math.pow(depth, 1.1) * 0.8);
        const i = (Y * W + X) * 4; buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
      }
      // mist between this range and the next
      if (L < layers - 1) for (let Y = 0; Y < H; Y++) {
        const yy = Y / sc, mb = h * (0.6 + L * 0.12), t = 1 - Math.abs(yy - mb) / (h * 0.14); if (t <= 0) continue;
        const a = t * t * (0.2 - L * 0.04);
        for (let X = 0; X < W; X++) { const i = (Y * W + X) * 4; buf[i] += (MIST[0] - buf[i]) * a; buf[i + 1] += (MIST[1] - buf[i + 1]) * a; buf[i + 2] += (MIST[2] - buf[i + 2]) * a; }
      }
    }
    { const off = document.createElement('canvas'); off.width = W; off.height = H; off.getContext('2d').putImageData(new ImageData(buf, W, H), 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(off, 0, 0, w, h); }
    // grain
    const n = Math.round(w * h / 9), gr = seeded(91);
    for (let i = 0; i < n; i++) { const x = gr() * w, y = gr() * h, a = gr() * 0.05; g.fillStyle = gr() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`; g.fillRect(x, y, 1, 1); }
    // the floor: the range sinks into the page
    const floor = g.createLinearGradient(0, h * 0.7, 0, h); floor.addColorStop(0, rgb(BG, 0)); floor.addColorStop(1, rgb(BG, 1));
    g.fillStyle = floor; g.fillRect(0, h * 0.7, w, h * 0.3);
    cv.dataset.drawn = w + 'x' + h;
  }
  const sweep = () => document.querySelectorAll('canvas.peaks').forEach((cv) => { if (cv.dataset.drawn !== cv.clientWidth + 'x' + cv.clientHeight) draw(cv); });
  let queued = false; const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; sweep(); }); };
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', later);
  document.addEventListener('DOMContentLoaded', later);
})();
