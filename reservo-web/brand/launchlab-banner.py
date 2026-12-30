# Two more X headers for Launchlab that say "laboratory" without a shelf of bottles:
#   reaction: one flask, and what rises from it climbing across the header like a launch
#   atom:     the flask as the nucleus, with particles on their orbits around it
# Both sit on a faint lattice of molecules. The name is a shadow on the wall.
import math, base64
FONT = "file:///home/user/Launchpad/.padbuild/pad-web/dist-lab/assets/sora-latin-wght-normal-DdqRvwsR.woff2"
FLASK = "data:image/svg+xml;base64," + base64.b64encode(open("/home/user/Launchpad/pad-web/public/brand/launchlab-flask.svg", "rb").read()).decode()

def lattice(cx, cy, seed=7):
    """A honeycomb of bonds, with a few rings drawn as molecules: double bonds and atoms at the corners."""
    R = 44; w = math.sqrt(3) * R; out = []; rings = []
    row = 0; y = -R
    while y < 500 + R:
        x = -w + (w / 2 if row % 2 else 0)
        while x < 1500 + w:
            pts = [(x + R * math.cos(math.radians(60 * i - 90)), y + R * math.sin(math.radians(60 * i - 90))) for i in range(6)]
            out.append("M" + " L".join(f"{px:.1f} {py:.1f}" for px, py in pts) + " Z")
            h = (int(x * 7 + y * 13) * 2654435761 + seed * 97) % 100
            if h < 9: rings.append(pts)
            x += w
        y += 1.5 * R; row += 1
    mol = ""
    for pts in rings:
        for i in (0, 2, 4):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % 6]; mx, my = sum(p[0] for p in pts) / 6, sum(p[1] for p in pts) / 6
            k = 0.16; mol += f'<path d="M{ax + (mx - ax) * k:.1f} {ay + (my - ay) * k:.1f} L{bx + (mx - bx) * k:.1f} {by + (my - by) * k:.1f}" stroke="#c9b4ff" stroke-opacity="0.5" stroke-width="2" stroke-linecap="round"/>'
        mol += "M".join([""]) + f'<path d="M' + " L".join(f"{px:.1f} {py:.1f}" for px, py in pts) + ' Z" fill="none" stroke="#c9b4ff" stroke-opacity="0.5" stroke-width="2" stroke-linejoin="round"/>'
        for i, (px, py) in enumerate(pts):
            if i % 2 == 0: mol += f'<circle cx="{px:.1f}" cy="{py:.1f}" r="4.200" fill="#e4d8ff" fill-opacity="0.8"/>'
    return f'''<g mask="url(#latfade)"><path d="{' '.join(out)}" fill="none" stroke="#b79bff" stroke-opacity="0.16" stroke-width="1.300"/>{mol}</g>'''

def ring(x, y, r, o=0.9):
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="#ffffff" fill-opacity="{o * 0.18:.2f}" stroke="#ffffff" stroke-opacity="{o:.2f}" stroke-width="{max(2, r * 0.18):.1f}"/>'

def spark(x, y, s, o=1.0):
    return f'<path transform="translate({x:.1f} {y:.1f}) scale({s / 34:.3f})" d="M0 -34 C4 -10 10 -4 34 0 C10 4 4 10 0 34 C-4 10 -10 4 -34 0 C-10 -4 -4 -10 0 -34 Z" fill="#fff" fill-opacity="{o}" filter="url(#glow)"/>'

def bez(p0, p1, p2, p3, t):
    u = 1 - t
    return (u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0], u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1])

def frame(body, cx, cy, text=True):
    word = '<text x="92" y="262" font-family="Sora" font-weight="800" font-size="102" letter-spacing="-5.600" fill="#b79bff" fill-opacity="0.16">Launchlab</text>' if text else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1500" height="500" viewBox="0 0 1500 500" style="display:block">
<defs>
  <filter id="b30" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="30"/></filter>
  <filter id="b6" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>
  <filter id="glow" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="4" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="shade" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="22" stdDeviation="24" flood-color="#4a1cc8" flood-opacity="0.6"/></filter>
  <radialGradient id="room" cx="{cx}" cy="{cy}" r="920" gradientUnits="userSpaceOnUse"><stop stop-color="#40209e"/><stop offset="0.28" stop-color="#25125f"/><stop offset="0.56" stop-color="#150b36"/><stop offset="1" stop-color="#0b0c11"/></radialGradient>
  <radialGradient id="lf" cx="{cx}" cy="{cy}" r="820" gradientUnits="userSpaceOnUse"><stop stop-color="#fff" stop-opacity="0"/><stop offset="0.2" stop-color="#fff" stop-opacity="0.15"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.9"/><stop offset="0.85" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0.1"/></radialGradient>
  <mask id="latfade"><rect width="1500" height="500" fill="url(#lf)"/></mask>
  <linearGradient id="trail" x1="1" y1="0" x2="0" y2="0"><stop stop-color="#8a55ff" stop-opacity="0"/><stop offset="0.35" stop-color="#a98bff" stop-opacity="0.75"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
</defs>
<rect width="1500" height="500" fill="url(#room)"/>
{lattice(cx, cy)}
{word}
{body}
</svg>'''

def reaction(text=True):
    fx, fy, fs = (1030, 96, 330) if text else (900, 96, 330)   # the flask leans to the left here, its mouth toward the open side
    cx, cy = fx + fs / 2, fy + fs / 2 + 10
    mouth = (fx + 92, fy + 36)
    p0, p1, p2, p3 = mouth, (mouth[0] - 90, mouth[1] - 118), (mouth[0] - 400, mouth[1] - 128), (mouth[0] - (560 if text else 500), mouth[1] + 4)
    pts = [bez(p0, p1, p2, p3, t / 60) for t in range(61)]
    line = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in pts)
    bubbles = ""
    for i, t in enumerate([0.03, 0.09, 0.16, 0.24, 0.33, 0.43, 0.54, 0.66, 0.79]):
        x, y = bez(p0, p1, p2, p3, t); off = (-1) ** i * (9 + 5 * (i % 3)); r = 17 - i * 1.300
        bubbles += ring(x + off * 0.4, y + off, max(r, 5), 0.95 - i * 0.05)
    hx, hy = p3
    body = f'''<ellipse cx="{cx}" cy="{fy + fs + 6}" rx="230" ry="26" fill="#8a55ff" fill-opacity="0.55" filter="url(#b30)"/>
<path d="{line}" fill="none" stroke="#a98bff" stroke-opacity="0.5" stroke-width="16" stroke-linecap="round" filter="url(#b6)"/>
<path d="{line}" fill="none" stroke="url(#trail)" stroke-width="3.500" stroke-linecap="round" stroke-dasharray="1 12"/>
{bubbles}
<circle cx="{hx}" cy="{hy}" r="34" fill="#c9b4ff" fill-opacity="0.5" filter="url(#b6)"/>
{spark(hx, hy, 30)}{spark(hx - 52, hy + 44, 9, 0.8)}{spark(hx + 40, hy - 52, 7, 0.7)}
<image href="{FLASK}" x="{-(fx + fs)}" y="{fy}" width="{fs}" height="{fs}" transform="scale(-1 1)" filter="url(#shade)"/>
{spark(fx + fs + 30, fy + 70, 11, 0.85)}{spark(fx + fs + 84, fy + 250, 7, 0.6)}'''
    return frame(body, cx, cy, text)

def atom(text=True):
    cx, cy = (1140, 250) if text else (960, 250)
    fs = 216
    orbits = ""; dots = ""
    for k, (ang, t) in enumerate([(0, 0.07), (60, 0.60), (-60, 0.36)]):
        rx, ry = 262, 92
        orbits += f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" transform="rotate({ang} {cx} {cy})" fill="none" stroke="#c9b4ff" stroke-opacity="0.6" stroke-width="2.200"/>'
        orbits += f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" transform="rotate({ang} {cx} {cy})" fill="none" stroke="#a98bff" stroke-opacity="0.35" stroke-width="10" filter="url(#b6)"/>'
        a = 2 * math.pi * t; ex, ey = rx * math.cos(a), ry * math.sin(a); r = math.radians(ang)
        px, py = cx + ex * math.cos(r) - ey * math.sin(r), cy + ex * math.sin(r) + ey * math.cos(r)
        col = ["#f0a8ff", "#ffffff", "#a8b6ff"][k]
        dots += f'<circle cx="{px:.1f}" cy="{py:.1f}" r="22" fill="{col}" fill-opacity="0.45" filter="url(#b6)"/><circle cx="{px:.1f}" cy="{py:.1f}" r="11" fill="{col}"/><circle cx="{px - 3.500:.1f}" cy="{py - 3.500:.1f}" r="3.500" fill="#fff"/>'
    body = f'''<circle cx="{cx}" cy="{cy}" r="150" fill="#7a3cff" fill-opacity="0.45" filter="url(#b30)"/>
{orbits}
<circle cx="{cx}" cy="{cy}" r="128" fill="#1a0d44" fill-opacity="0.55"/>
<circle cx="{cx}" cy="{cy}" r="128" fill="none" stroke="#c9b4ff" stroke-opacity="0.35" stroke-width="1.500" stroke-dasharray="3 8"/>
<image href="{FLASK}" x="{cx - fs / 2}" y="{cy - fs / 2 - 4}" width="{fs}" height="{fs}" filter="url(#shade)"/>
{dots}
{spark(cx - 300, cy - 150, 11, 0.85)}{spark(cx + 296, cy + 150, 9, 0.7)}{spark(cx + 250, cy - 176, 7, 0.6)}'''
    return frame(body, cx, cy, text)

head = f'<html><head><style>@font-face {{ font-family: Sora; src: url("{FONT}"); font-weight: 100 800; }} body {{ margin: 0; background: #555; }}</style></head><body>'
for name, fn in [("reaction", reaction), ("atom", atom)]:
    open(f"{name}.html", "w").write(head + fn(True) + "</body></html>")
    open(f"{name}-notext.html", "w").write(head + fn(False) + "</body></html>")
