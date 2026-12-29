// Deterministic sample series for the explainer chart: a climb with a stepping floor, then a sell-off onto the floor.
(function (root) {
  let a = 77;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pts = []; const steps = [];
  let p = 1, f = 0.985, held = 0;
  const N = 240;
  for (let i = 0; i < N; i++) {
    if (i > 0) { const shock = (rnd() + rnd() + rnd() - 1.5) * 2 * 0.034; p = Math.max(f * 1.02, p * (1 + 0.0088 + (i < 30 ? 0.01 : 0) + shock)); }
    if (p >= f * 1.25 * 1.5625) held++; else held = 0;
    if (held >= 3) { f *= 1.25; held = 0; steps.push(i); }
    pts.push({ p, f });
  }
  const P = pts[N - 1].p, F = pts[N - 1].f, M = 84;
  for (let j = 1; j <= M; j++) {
    const u = j / M; let q;
    if (u < 0.6) { const k = u / 0.6; q = F + (P - F) * Math.pow(1 - k, 1.7) * (1 + (rnd() - 0.5) * 0.10); }
    else q = F * (1 + Math.max(0, Math.sin((u - 0.6) * 22)) * 0.022 * (1 - (u - 0.6) / 0.4));
    pts.push({ p: Math.max(F, q), f: F });
  }
  root.SERIES = { pts, steps, growth: N, total: pts.length };
})(typeof window !== 'undefined' ? window : globalThis);
