# A laboratory scene for Launchlab's X header: glassware on a bench, drawn the way the flask of the logo is.
FONT = "file:///home/user/Launchpad/.padbuild/pad-web/dist-lab/assets/sora-latin-wght-normal-DdqRvwsR.woff2"
N = [0]
VIOLET = ("#a274ff", "#7434f5", "#3a0bb8", "#efe6ff", "#b08dff")
PINK = ("#f08cff", "#c63df0", "#7a12b0", "#ffe6ff", "#f0a8ff")
BLUE = ("#8fa2ff", "#4f5cf5", "#1f24b0", "#e6ebff", "#a8b6ff")
MINT = ("#8ff0e0", "#2fc4b4", "#0c7a78", "#e6fffb", "#9af0e4")

def vessel(outer, inner, level, liq, x, y, s=1.0, extra="", hi="", rot=0, floor=None, rx=400, ry=13):
    """One piece of glass: its wall, the hollow, the liquid with its surface, the edges and the light on it."""
    N[0] += 1; k = f"v{N[0]}"; top, mid, deep, surf_a, surf_b = liq
    floor = floor if floor is not None else 9999
    return f'''<g transform="translate({x} {y}) scale({s}) rotate({rot})">
<defs>
  <linearGradient id="{k}g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffffff"/><stop offset="0.45" stop-color="#efe9ff"/><stop offset="1" stop-color="#b39df7"/></linearGradient>
  <linearGradient id="{k}r" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffffff"/><stop offset="0.55" stop-color="#e4dbff"/><stop offset="1" stop-color="#9478f0"/></linearGradient>
  <linearGradient id="{k}l" x1="0" y1="{level}" x2="0" y2="{level + 190}" gradientUnits="userSpaceOnUse"><stop stop-color="{top}"/><stop offset="0.4" stop-color="{mid}"/><stop offset="1" stop-color="{deep}"/></linearGradient>
  <linearGradient id="{k}t" x1="0" y1="0" x2="1" y2="0"><stop stop-color="{surf_a}"/><stop offset="1" stop-color="{surf_b}"/></linearGradient>
  <linearGradient id="{k}h" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b9a4ff" stop-opacity="0.5"/><stop offset="1" stop-color="#6d49ea" stop-opacity="0.78"/></linearGradient>
  <clipPath id="{k}c"><path d="{inner}"/></clipPath>
</defs>
<path d="{outer}" fill="url(#{k}g)"/>
<path d="{inner}" fill="url(#{k}h)"/>
<g clip-path="url(#{k}c)">
  <path d="{inner}" fill="none" stroke="#1d0a70" stroke-opacity="0.5" stroke-width="16" filter="url(#b8)"/>
  <path d="M-600 {level} L{-rx} {level} A{rx} {ry} 0 0 0 {rx} {level} L600 {level} L600 {level + 900} L-600 {level + 900} Z" fill="url(#{k}l)"/>
  <ellipse cx="0" cy="{level}" rx="{rx}" ry="{ry}" fill="url(#{k}t)"/>
  <path d="M{-rx} {level} A{rx} {ry} 0 0 0 {rx} {level}" fill="none" stroke="#ffffff" stroke-width="3.500" stroke-opacity="0.95"/>
  {extra}
</g>
<path d="{inner}" fill="none" stroke="#2a1296" stroke-opacity="0.45" stroke-width="6" stroke-linejoin="round"/>
<path d="{inner}" fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="2.200" stroke-linejoin="round"/>
<path d="{outer}" fill="none" stroke="url(#{k}r)" stroke-width="8" stroke-linejoin="round"/>
{hi}
</g>'''

def ring(x, y, r, o=0.9):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="#ffffff" fill-opacity="{o * 0.2}" stroke="#ffffff" stroke-opacity="{o}" stroke-width="{max(2.2, r * 0.2):.1f}"/>'

def flask(x, y, s, liq, level=300, rot=0):
    outer = "M-60 -180 L-60 -98 C-60 -78 -66 -64 -76 -50 L-178 88 C-212 136 -180 182 -126 182 L126 182 C180 182 212 136 178 88 L76 -50 C66 -64 60 -78 60 -98 L60 -180 Z"
    inner = "M-37 -174 L-37 -94 C-37 -69 -44 -52 -56 -36 L-157 101 C-179 133 -159 159 -123 159 L123 159 C159 159 179 133 157 101 L56 -36 C44 -52 37 -69 37 -94 L37 -174 Z"
    lv = level - 284
    extra = ring(-22, lv + 72, 17) + ring(42, lv + 46, 10) + ring(-58, lv + 108, 6.500, 0.8) + ring(-4, -40, 8) + ring(14, -96, 5.500, 0.8)
    hi = '<path d="M-49 -162 L-49 -94 C-49 -71 -56 -55 -66 -41 L-144 66" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" filter="url(#b2)"/><path d="M-160 108 C-167 124 -161 140 -146 148" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-opacity="0.9" filter="url(#b2)"/><path d="M158 112 C167 128 159 144 142 148" fill="none" stroke="#fff" stroke-width="5.500" stroke-linecap="round" stroke-opacity="0.65" filter="url(#b2)"/>'
    lip = f'<rect x="-90" y="-236" width="180" height="60" rx="30" fill="#f4f0ff" stroke="#d9cdff" stroke-width="8"/><rect x="-70" y="-218" width="140" height="24" rx="12" fill="#3a1ea8" fill-opacity="0.5"/><path d="M-66 -225 L6 -225" stroke="#fff" stroke-width="7" stroke-linecap="round" filter="url(#b2)"/>'
    return vessel(outer, inner, lv, liq, x, y, s, extra, hi + lip, rot, rx=110, ry=17)

def tube(x, y, s, liq, level, rot=0):
    outer = "M-28 -230 L-28 -28 A28 28 0 0 0 28 -28 L28 -230 Z"
    inner = "M-19 -226 L-19 -30 A19 19 0 0 0 19 -30 L19 -226 Z"
    extra = ring(-4, level + 44, 6) + ring(6, level + 20, 4, 0.85)
    hi = '<path d="M-23.500 -214 L-23.500 -44" stroke="#fff" stroke-width="4.500" stroke-linecap="round" filter="url(#b2)"/>'
    lip = '<rect x="-36" y="-246" width="72" height="22" rx="11" fill="#f4f0ff" stroke="#d9cdff" stroke-width="6"/>'
    return vessel(outer, inner, level, liq, x, y, s, extra, hi + lip, rot, rx=20, ry=5)

def beaker(x, y, s, liq, level):
    outer = "M-96 -200 L-96 -26 Q-96 0 -70 0 L70 0 Q96 0 96 -26 L96 -200 Z"
    inner = "M-86 -196 L-86 -30 Q-86 -10 -66 -10 L66 -10 Q86 -10 86 -30 L86 -196 Z"
    extra = ring(-30, level + 50, 9) + ring(22, level + 30, 6, 0.85) + ring(48, level + 76, 5, 0.8)
    ticks = "".join(f'<path d="M40 {-40 - i * 30} L{66 if i % 2 == 0 else 56} {-40 - i * 30}" stroke="#fff" stroke-opacity="0.85" stroke-width="3.500" stroke-linecap="round"/>' for i in range(5))
    hi = '<path d="M-90 -184 L-90 -40" stroke="#fff" stroke-width="5" stroke-linecap="round" filter="url(#b2)"/>' + ticks
    lip = '<path d="M-108 -204 Q-108 -214 -98 -214 L104 -214 Q118 -214 110 -204 L100 -196 L-100 -196 Q-108 -196 -108 -204 Z" fill="#f4f0ff" stroke="#d9cdff" stroke-width="6" stroke-linejoin="round"/>'
    return vessel(outer, inner, level, liq, x, y, s, extra, hi + lip, rx=87, ry=12)

def bulb(x, y, s, liq, level):
    outer = "M-30 -250 L-30 -164 A92 92 0 1 0 30 -164 L30 -250 Z"
    inner = "M-20 -246 L-20 -158 A82 82 0 1 0 20 -158 L20 -246 Z"
    extra = ring(-18, level + 40, 8) + ring(20, level + 22, 5, 0.85)
    hi = '<path d="M-64 -112 A76 76 0 0 0 -70 -40" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" filter="url(#b2)"/><path d="M-25 -238 L-25 -176" stroke="#fff" stroke-width="4" stroke-linecap="round" filter="url(#b2)"/>'
    lip = '<rect x="-40" y="-266" width="80" height="24" rx="12" fill="#f4f0ff" stroke="#d9cdff" stroke-width="6"/>'
    return vessel(outer, inner, level, liq, x, y, s, extra, hi + lip, rx=81, ry=11)

def spark(x, y, s, o=1):
    return f'<path transform="translate({x} {y}) scale({s / 34})" d="M0 -34 C4 -10 10 -4 34 0 C10 4 4 10 0 34 C-4 10 -10 4 -34 0 C-10 -4 -4 -10 0 -34 Z" fill="#fff" fill-opacity="{o}" filter="url(#glow)"/>'

def scene(text=True):
    N[0] = 0
    B = 404  # where the bench's top edge is
    ox = 0 if text else -210
    rack_x = 712 + ox
    tubes = [(rack_x + 0, PINK, -150), (rack_x + 62, VIOLET, -110), (rack_x + 124, BLUE, -170), (rack_x + 186, MINT, -128)]
    glass = ""
    # the rack: a back rail, the tubes, then the front rail and its feet
    glass += f'<rect x="{rack_x - 44}" y="{B - 138}" width="274" height="16" rx="8" fill="#2a1a66" stroke="#5a3fd0" stroke-opacity="0.5" stroke-width="2"/>'
    for tx, liq, lv in tubes: glass += tube(tx, B - 12, 0.86, liq, lv)
    glass += f'<rect x="{rack_x - 50}" y="{B - 74}" width="286" height="20" rx="10" fill="#3a2594" stroke="#8f74ea" stroke-opacity="0.7" stroke-width="2.500"/><path d="M{rack_x - 44} {B - 68} L{rack_x + 220} {B - 68}" stroke="#fff" stroke-opacity="0.35" stroke-width="2.500" stroke-linecap="round"/>'
    glass += f'<rect x="{rack_x - 50}" y="{B - 74}" width="16" height="74" rx="8" fill="#3a2594" stroke="#8f74ea" stroke-opacity="0.7" stroke-width="2.500"/><rect x="{rack_x + 220}" y="{B - 74}" width="16" height="74" rx="8" fill="#3a2594" stroke="#8f74ea" stroke-opacity="0.7" stroke-width="2.500"/>'
    hero_x = 1104 + ox
    glass += flask(hero_x, B - 121, 0.66, VIOLET, 318)
    glass += beaker(1316 + ox, B, 0.74, BLUE, -120)
    glass += bulb(1438 + ox, B - 4, 0.62, PINK, -96)
    # what rises from the flask
    rise = "".join([ring(hero_x + 8, B - 300, 9), ring(hero_x - 22, B - 338, 14), ring(hero_x + 30, B - 372, 8, 0.8), ring(hero_x - 4, B - 414, 20, 0.75), ring(hero_x + 52, B - 440, 11, 0.55)])
    sparks = spark(hero_x - 190, B - 250, 15, 0.95) + spark(hero_x + 168, B - 286, 10, 0.85) + spark(rack_x - 84, B - 300, 9, 0.7) + spark(1392 + ox, B - 236, 8, 0.7)
    # the name sits in the room like a shadow on the wall: tone on tone, no light of its own
    word = f'<text x="92" y="252" font-family="Sora" font-weight="800" font-size="102" letter-spacing="-5.600" fill="#b79bff" fill-opacity="0.16">Launchlab</text>' if text else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="500" viewBox="0 0 1500 500" style="display:block">
<defs>
  <filter id="b2" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.500"/></filter>
  <filter id="b8" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="8"/></filter>
  <filter id="b30" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="30"/></filter>
  <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3.500"/></filter>
  <filter id="glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="wordglow" x="-10%" y="-40%" width="120%" height="180%"><feDropShadow dx="0" dy="2" stdDeviation="18" flood-color="#7132f5" flood-opacity="0.45"/></filter>
  <radialGradient id="room" cx="{hero_x}" cy="270" r="900" gradientUnits="userSpaceOnUse"><stop stop-color="#3b1d96"/><stop offset="0.3" stop-color="#23115c"/><stop offset="0.58" stop-color="#140b35"/><stop offset="1" stop-color="#0b0c11"/></radialGradient>
  <linearGradient id="bench" x1="0" y1="{B}" x2="0" y2="500" gradientUnits="userSpaceOnUse"><stop stop-color="#1c1050"/><stop offset="0.35" stop-color="#130b36"/><stop offset="1" stop-color="#0b0c11"/></linearGradient>
  <linearGradient id="edge" x1="0" y1="0" x2="1500" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#b79bff" stop-opacity="0"/><stop offset="0.45" stop-color="#b79bff" stop-opacity="0.55"/><stop offset="0.78" stop-color="#e4d8ff" stop-opacity="0.95"/><stop offset="1" stop-color="#b79bff" stop-opacity="0.5"/></linearGradient>
  <linearGradient id="fade" x1="0" y1="{B}" x2="0" y2="500" gradientUnits="userSpaceOnUse"><stop stop-color="#fff" stop-opacity="0.34"/><stop offset="0.8" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <mask id="mirror"><rect x="0" y="{B}" width="1500" height="{500 - B}" fill="url(#fade)"/></mask>
  <pattern id="dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="9" cy="9" r="1.500" fill="#c9b4ff"/></pattern>
  <radialGradient id="dotfade" cx="{hero_x}" cy="250" r="640" gradientUnits="userSpaceOnUse"><stop stop-color="#fff" stop-opacity="0"/><stop offset="0.3" stop-color="#fff" stop-opacity="0.1"/><stop offset="0.62" stop-color="#fff" stop-opacity="0.42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <mask id="dotmask"><rect width="1500" height="{B}" fill="url(#dotfade)"/></mask>
  <g id="glassware">{glass}</g>
</defs>
<rect width="1500" height="500" fill="url(#room)"/>
<rect width="1500" height="{B}" fill="url(#dots)" mask="url(#dotmask)"/>
<!-- the bench, and the glass mirrored in it -->
<rect x="0" y="{B}" width="1500" height="{500 - B}" fill="url(#bench)"/>
<g mask="url(#mirror)"><use href="#glassware" transform="translate(0 {2 * B}) scale(1 -1)"/></g>
<rect x="0" y="{B}" width="1500" height="{500 - B}" fill="#0b0c11" fill-opacity="0.25"/>
<ellipse cx="{hero_x}" cy="{B + 6}" rx="250" ry="30" fill="#8a55ff" fill-opacity="0.5" filter="url(#b30)"/>
<ellipse cx="{rack_x + 93}" cy="{B + 6}" rx="170" ry="20" fill="#c63df0" fill-opacity="0.22" filter="url(#b30)"/>
<ellipse cx="{1340 + ox}" cy="{B + 6}" rx="150" ry="20" fill="#4f5cf5" fill-opacity="0.28" filter="url(#b30)"/>
<rect x="0" y="{B - 1}" width="1500" height="2.500" fill="url(#edge)"/>
<use href="#glassware"/>
{rise}{sparks}
{word}
</svg>'''

head = f'<html><head><style>@font-face {{ font-family: Sora; src: url("{FONT}"); font-weight: 100 800; }} body {{ margin: 0; background: #555; }}</style></head><body>'
# one page for each picture: the two drawings share the names of their parts
open("lab.html", "w").write(head + scene(True) + "</body></html>")
open("lab-notext.html", "w").write(head + scene(False) + "</body></html>")
