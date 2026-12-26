# A picture for Launchlab's posts: a laboratory bench. One rig, left to right: a flask over a burner, the tube that
# rises from it, a coil condenser, and what drips out of it into the Launchlab flask. No words but the name, which
# is a shadow on the front of the bench.
# Writes an HTML page; brand/launchlab-lab.cjs turns it into a PNG.
import math, base64, re, sys

W, H, BENCH = 1600, 900, 700
FONT = "file:///home/user/Launchpad/.padbuild/pad-web/dist-lab/assets/sora-latin-wght-normal-DdqRvwsR.woff2"
# the mark's flask, stood upright for the bench (the liquid in it is drawn level either way)
flask = open("/home/user/Launchpad/pad-web/public/brand/launchlab-flask.svg").read()
flask = re.sub(r'rotate\(11 256 285\)', 'rotate(0 256 285)', flask)
# without the mark's own spark: the bench has its own
flask = flask[:flask.index('<path d="M118 116')] + "</svg>"
FLASK = "data:image/svg+xml;base64," + base64.b64encode(flask.encode()).decode()

GLASS = 'fill="#b79bff" fill-opacity="0.09" stroke="#e9e0ff" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"'
METAL = 'fill="#2a2258" stroke="#9c8de6" stroke-width="2.5" stroke-linejoin="round"'


def lattice():
    R = 46; w = math.sqrt(3) * R; out = []; row = 0; y = -R
    while y < BENCH + R:
        x = -w + (w / 2 if row % 2 else 0)
        while x < W + w:
            pts = [(x + R * math.cos(math.radians(60 * i - 90)), y + R * math.sin(math.radians(60 * i - 90))) for i in range(6)]
            out.append("M" + " L".join(f"{px:.1f} {py:.1f}" for px, py in pts) + " Z")
            x += w
        y += 1.5 * R; row += 1
    return f'<path d="{" ".join(out)}" fill="none" stroke="#b79bff" stroke-opacity="0.13" stroke-width="1.3" mask="url(#wallfade)"/>'


def tube(d, flow=True):
    """A glass tube along a path: the wall, the hollow, and what moves inside it."""
    s = f'<path d="{d}" fill="none" stroke="#e9e0ff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>'
    s += f'<path d="{d}" fill="none" stroke="#2b1876" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>'
    if flow: s += f'<path d="{d}" fill="none" stroke="#a37bff" stroke-width="4" stroke-linecap="round" stroke-dasharray="2 16" stroke-opacity="0.95"/>'
    return s


def ring(x, y, r, o=0.9):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="#ffffff" fill-opacity="{o * 0.2:.2f}" stroke="#ffffff" stroke-opacity="{o}" stroke-width="{max(2, r * 0.3):.1f}"/>'


def spark(x, y, s, o=1.0):
    p = "M0 -34 C4 -10 10 -4 34 0 C10 4 4 10 0 34 C-4 10 -10 4 -34 0 C-10 -4 -4 -10 0 -34 Z"
    return (f'<path transform="translate({x} {y}) scale({s / 34:.3f})" d="{p}" fill="#c9b4ff" fill-opacity="{0.9 * o}" filter="url(#b8)"/>'
            f'<path transform="translate({x} {y}) scale({s / 34:.3f})" d="{p}" fill="#ffffff" fill-opacity="{o}"/>')


def stand(x, top, base_w=150):
    return (f'<rect x="{x - 4}" y="{top}" width="8" height="{BENCH - 12 - top}" rx="4" fill="url(#rod)"/>'
            f'<rect x="{x - base_w / 2 + 40}" y="{BENCH - 15}" width="{base_w}" height="15" rx="5" {METAL}/>')


def round_flask():
    cx, cy, r = 400, 500, 85
    s = f'<clipPath id="rf"><circle cx="{cx}" cy="{cy}" r="{r - 3}"/></clipPath>'
    s += f'<ellipse cx="{cx}" cy="{cy + 30}" rx="110" ry="80" fill="#7a3cff" fill-opacity="0.35" filter="url(#b26)"/>'
    s += f'<path d="M378 332 L378 418 A{r} {r} 0 1 0 422 418 L422 332 Z" {GLASS}/>'
    s += f'<g clip-path="url(#rf)"><rect x="300" y="508" width="200" height="100" fill="url(#liq)"/><ellipse cx="{cx}" cy="560" rx="60" ry="30" fill="url(#core)"/>'
    s += f'<ellipse cx="{cx}" cy="508" rx="84" ry="9" fill="url(#top)"/><path d="M316 508 A84 9 0 0 0 484 508" fill="none" stroke="#ffffff" stroke-width="3" stroke-opacity="0.9"/>'
    s += ring(378, 548, 9) + ring(418, 532, 6) + ring(402, 566, 4.5, 0.8) + ring(436, 556, 3.5, 0.7) + '</g>'
    s += ring(396, 478, 5.5, 0.8) + ring(406, 446, 4.5, 0.7) + ring(397, 408, 3.6, 0.6) + ring(403, 372, 3, 0.5)
    s += '<path d="M336 462 A74 74 0 0 0 344 545" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round" stroke-opacity="0.85" filter="url(#b2)"/>'
    s += '<path d="M386 344 L386 404" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round" stroke-opacity="0.6" filter="url(#b2)"/>'
    s += '<rect x="371" y="316" width="58" height="22" rx="6" fill="#d9ccff" stroke="#ffffff" stroke-opacity="0.7" stroke-width="2"/>'
    return s


def burner():
    s = '<ellipse cx="400" cy="604" rx="46" ry="30" fill="#8a52ff" fill-opacity="0.55" filter="url(#b16)"/>'
    s += '<path d="M400 586 C415 604 420 618 400 634 C380 618 385 604 400 586 Z" fill="url(#flame)"/>'
    s += '<path d="M400 604 C407 613 408 622 400 630 C392 622 393 613 400 604 Z" fill="#ffffff" fill-opacity="0.95"/>'
    s += f'<rect x="390" y="630" width="20" height="58" rx="4" {METAL}/><rect x="385" y="656" width="30" height="11" rx="4" {METAL}/>'
    s += f'<rect x="368" y="{BENCH - 14}" width="64" height="14" rx="5" {METAL}/>'
    return s


def condenser():
    pts = []
    for i in range(0, 369, 2):
        a = 18 * min(1, max(0, (i - 26) / 14)) * min(1, max(0, (342 - i) / 14))
        pts.append(f"{i} {a * math.sin(2 * math.pi * (i - 26) / 34):.1f}")
    coil = "M" + " L".join(pts)
    s = '<g transform="translate(610 150) rotate(22.4)">'
    s += f'<rect x="66" y="-56" width="15" height="28" rx="4" {GLASS}/><rect x="288" y="28" width="15" height="28" rx="4" {GLASS}/>'
    s += f'<rect x="24" y="-33" width="320" height="66" rx="33" {GLASS}/>'
    s += f'<path d="{coil}" fill="none" stroke="#e9e0ff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>'
    s += f'<path d="{coil}" fill="none" stroke="#7a3cff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>'
    s += '<path d="M52 -22 L310 -22" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-opacity="0.6" filter="url(#b2)"/>'
    s += '</g>'
    return s


def rack():
    s = ""
    for i, (x, lvl, col) in enumerate([(490, 618, "#7a3cff"), (530, 596, "#b06bff"), (570, 636, "#5b6bff"), (610, 606, "#9a5cff")]):
        s += f'<clipPath id="tt{i}"><path d="M{x - 9} 556 L{x - 9} 668 A9 9 0 0 0 {x + 9} 668 L{x + 9} 556 Z"/></clipPath>'
        s += f'<path d="M{x - 11} 556 L{x - 11} 668 A11 11 0 0 0 {x + 11} 668 L{x + 11} 556" {GLASS} stroke-width="4"/>'
        s += f'<g clip-path="url(#tt{i})"><rect x="{x - 12}" y="{lvl}" width="24" height="80" fill="{col}"/><rect x="{x - 12}" y="{lvl}" width="24" height="3" fill="#ffffff" fill-opacity="0.75"/></g>'
        s += f'<path d="M{x - 14} 556 L{x + 14} 556" stroke="#e9e0ff" stroke-width="5" stroke-linecap="round"/>'
        s += f'<path d="M{x - 6} 568 L{x - 6} 652" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-opacity="0.55"/>'
    s += f'<rect x="462" y="588" width="176" height="12" rx="5" {METAL} fill-opacity="0.92"/>'
    s += f'<rect x="462" y="588" width="9" height="100" rx="3" {METAL}/><rect x="629" y="588" width="9" height="100" rx="3" {METAL}/>'
    s += f'<rect x="454" y="{BENCH - 14}" width="192" height="14" rx="5" {METAL}/>'
    return s


def microscope():
    s = f'<rect x="1262" y="{BENCH - 16}" width="150" height="16" rx="7" {METAL}/>'
    s += '<path d="M1392 686 C1412 630 1404 548 1340 508" fill="none" stroke="#9c8de6" stroke-width="23" stroke-linecap="round"/>'
    s += '<path d="M1392 686 C1412 630 1404 548 1340 508" fill="none" stroke="#2a2258" stroke-width="18" stroke-linecap="round"/>'
    s += f'<rect x="1318" y="644" width="12" height="42" rx="3" {METAL}/><rect x="1276" y="634" width="96" height="11" rx="5" {METAL}/>'
    s += '<ellipse cx="1324" cy="632" rx="18" ry="4.5" fill="#b995ff" filter="url(#b2)"/>'
    s += '<g transform="translate(1302 536) rotate(-18)">'
    s += f'<rect x="-8" y="52" width="16" height="26" rx="4" {METAL}/><rect x="-12" y="46" width="24" height="12" rx="4" {METAL}/>'
    s += f'<rect x="-9" y="-104" width="18" height="36" rx="5" {METAL}/><rect x="-13" y="-110" width="26" height="10" rx="4" {METAL}/>'
    s += f'<rect x="-17" y="-72" width="34" height="122" rx="8" {METAL}/>'
    s += '<path d="M-8 -58 L-8 36" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-opacity="0.4"/></g>'
    s += f'<circle cx="1398" cy="600" r="14" {METAL}/><circle cx="1398" cy="600" r="4.5" fill="#9c8de6"/>'
    return s


def page(name=True):
    d1 = "M400 318 L400 215 C400 150 483 98 548 125 L610 150"
    d2 = "M950 290 C1000 311 1030 318 1030 350 L1030 372"
    rig = stand(200, 150) + stand(670, 222, 120)
    rig += f'<rect x="204" y="366" width="170" height="9" rx="4" {METAL}/><rect x="366" y="358" width="68" height="25" rx="7" {METAL}/>'
    rig += burner() + round_flask() + tube(d1) + condenser() + tube(d2)
    rig += f'<path d="M650 197 L655 213 L685 227 L692 214" fill="none" stroke="#9c8de6" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'
    rig += rack()
    rig += '<path d="M1030 380 C1036 389 1038 394 1030 400 C1022 394 1024 389 1030 380 Z" fill="#c9b4ff"/>'
    rig += f'<image href="{FLASK}" x="848" y="390" width="330" height="330"/>'
    rig += microscope()
    rig += spark(1196, 372, 30) + spark(1248, 452, 13, 0.85) + spark(1150, 300, 11, 0.8) + ring(1218, 312, 6, 0.7) + ring(1104, 348, 4, 0.6)
    word = f'<text x="{W / 2}" y="838" text-anchor="middle" font-family="Sora" font-weight="800" font-size="112" letter-spacing="-3" fill="#ffffff" fill-opacity="0.085">Launchlab</text>' if name else ""
    return f'''<!doctype html><meta charset="utf-8"><style>@font-face{{font-family:Sora;src:url({FONT});font-weight:100 800}}html,body{{margin:0;background:#07060d}}svg{{display:block}}</style>
<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="{W}" y2="{H}" gradientUnits="userSpaceOnUse"><stop stop-color="#07060d"/><stop offset="0.45" stop-color="#120a34"/><stop offset="1" stop-color="#2a1487"/></linearGradient>
  <radialGradient id="lampA" cx="1160" cy="520" r="560" gradientUnits="userSpaceOnUse"><stop stop-color="#7a3cff" stop-opacity="0.55"/><stop offset="1" stop-color="#7a3cff" stop-opacity="0"/></radialGradient>
  <radialGradient id="lampB" cx="422" cy="470" r="420" gradientUnits="userSpaceOnUse"><stop stop-color="#6a3df0" stop-opacity="0.28"/><stop offset="1" stop-color="#6a3df0" stop-opacity="0"/></radialGradient>
  <radialGradient id="wf" cx="900" cy="330" r="820" gradientUnits="userSpaceOnUse"><stop stop-color="#fff"/><stop offset="0.6" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0.1"/></radialGradient>
  <mask id="wallfade"><rect width="{W}" height="{H}" fill="url(#wf)"/></mask>
  <linearGradient id="bench" x1="0" y1="{BENCH}" x2="0" y2="{H}" gradientUnits="userSpaceOnUse"><stop stop-color="#1d1450"/><stop offset="0.12" stop-color="#110b30"/><stop offset="1" stop-color="#07060f"/></linearGradient>
  <linearGradient id="edge" x1="0" y1="0" x2="{W}" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#b79bff" stop-opacity="0.15"/><stop offset="0.7" stop-color="#d9ccff" stop-opacity="0.9"/><stop offset="1" stop-color="#b79bff" stop-opacity="0.4"/></linearGradient>
  <linearGradient id="rod" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#bcaeff"/><stop offset="1" stop-color="#5d4fb0"/></linearGradient>
  <linearGradient id="liq" x1="0" y1="508" x2="0" y2="590" gradientUnits="userSpaceOnUse"><stop stop-color="#a274ff"/><stop offset="0.4" stop-color="#7434f5"/><stop offset="1" stop-color="#3a0bb8"/></linearGradient>
  <linearGradient id="top" x1="316" y1="500" x2="484" y2="516" gradientUnits="userSpaceOnUse"><stop stop-color="#efe6ff"/><stop offset="1" stop-color="#b08dff"/></linearGradient>
  <radialGradient id="core" cx="390" cy="556" r="60" gradientUnits="userSpaceOnUse"><stop stop-color="#d9c6ff" stop-opacity="0.7"/><stop offset="1" stop-color="#d9c6ff" stop-opacity="0"/></radialGradient>
  <linearGradient id="flame" x1="0" y1="586" x2="0" y2="634" gradientUnits="userSpaceOnUse"><stop stop-color="#7a3cff"/><stop offset="0.6" stop-color="#b995ff"/><stop offset="1" stop-color="#efe6ff"/></linearGradient>
  <filter id="b2" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.4"/></filter>
  <filter id="b8" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="8"/></filter>
  <filter id="b16" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
  <filter id="b26" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="24"/></filter>
  <filter id="b40" x="-50%" y="-80%" width="200%" height="260%"><feGaussianBlur stdDeviation="30"/></filter>
</defs>
<rect width="{W}" height="{H}" fill="url(#bg)"/>
<rect width="{W}" height="{H}" fill="url(#lampA)"/><rect width="{W}" height="{H}" fill="url(#lampB)"/>
{lattice()}
<rect x="0" y="{BENCH}" width="{W}" height="{H - BENCH}" fill="url(#bench)"/>
<ellipse cx="1037" cy="{BENCH + 6}" rx="230" ry="26" fill="#7a3cff" fill-opacity="0.5" filter="url(#b40)"/>
<ellipse cx="422" cy="{BENCH + 6}" rx="150" ry="20" fill="#7a3cff" fill-opacity="0.3" filter="url(#b40)"/>
<rect x="0" y="{BENCH}" width="{W}" height="2.5" fill="url(#edge)"/>
{word}
<g transform="translate(22 0)">{rig}</g>
</svg>'''


out = sys.argv[1]
open(out + "/lab-bench.html", "w").write(page(True))
open(out + "/lab-bench-notext.html", "w").write(page(False))
print("written")
