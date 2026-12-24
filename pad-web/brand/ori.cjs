// Builds Ori's outline as one smooth vector path: a round body whose radius swells into a few arms.
// Used by render.cjs, which writes the logo files and the site's copy of the shape.
const C = [32, 32.6];
// [angle in degrees clockwise from up, extra length, half-width in degrees, tip roundness]
const ARMS = [[-37, 11.2, 30, 0.72], [25, 6.2, 26, 0.85], [83, 11, 29, 0.72], [146, 7.4, 27, 0.8], [205, 11.2, 30, 0.72], [268, 5.8, 26, 0.85]];
const R0 = 16.6;

function radius(deg) {
  let r = R0;
  for (const [a, h, w, p] of ARMS) {
    let d = ((deg - a + 540) % 360) - 180;
    if (Math.abs(d) < w) r += h * Math.pow((1 + Math.cos((Math.PI * d) / w)) / 2, p);
  }
  return r;
}
function outline(step = 3) {
  const pts = [];
  for (let d = 0; d < 360; d += step) { const r = radius(d), t = (d * Math.PI) / 180; pts.push([C[0] + r * Math.sin(t), C[1] - r * Math.cos(t)]); }
  const n = pts.length, f = (v) => +v.toFixed(2);
  let s = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    s += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return s + "Z";
}
const BODY = outline();
// loose drops flung off the two longest arms
const DROPS = [[83, 30.6, 1.75], [205, 30.2, 1.45]].map(([d, r, s]) => { const t = (d * Math.PI) / 180; return [+(C[0] + r * Math.sin(t)).toFixed(2), +(C[1] - r * Math.cos(t)).toFixed(2), s]; });
const EYE = { cx: 32, cy: 32.2, r: 11.2, px: 34.3, py: 31.1, pr: 5.7, hx: 36.6, hy: 28.8, hr: 1.75 };

/** Ori as SVG markup on a 64 grid. body: fill of the blot; pupil: fill of the pupil. */
function ori(body, pupil, white = "#fff") {
  return `<path fill="${body}" d="${BODY}"/>` + DROPS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${body}"/>`).join("") +
    `<circle cx="${EYE.cx}" cy="${EYE.cy}" r="${EYE.r}" fill="${white}"/><circle cx="${EYE.px}" cy="${EYE.py}" r="${EYE.pr}" fill="${pupil}"/><circle cx="${EYE.hx}" cy="${EYE.hy}" r="${EYE.hr}" fill="${white}"/>`;
}
module.exports = { BODY, DROPS, EYE, ori };

