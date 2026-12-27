# Dokex's X header and profile picture, as pages that brand/dokex-banner.cjs turns into PNGs.
#
# The header is black with a fine grid. On the left, the mark and the name. On the right, square modules climb
# from the lower left to the upper right and thin out as they go: the mark's own squares, lifting off.
# Everything that matters sits inside x 100-1400 and y 90-410, which X keeps on every screen; the lower left
# corner, where the profile picture overlaps the header, is left empty.
import sys, random

W, H, CELL = 1500, 500, 50
FONT = "file:///home/user/Launchpad/.padbuild/pad-web/dist-lab/assets/sora-latin-wght-normal-DdqRvwsR.woff2"
D = "M0 0 H200 V100 H100 V200 H200 V300 H0 Z M200 100 H300 V200 H200 Z"


def climb():
    """The squares: a solid stair along the diagonal, and looser ones around it that fade with distance."""
    rnd = random.Random(11)
    out, taken = [], set()
    stair = [(17, 7), (18, 7), (18, 6), (19, 6), (19, 5), (20, 5), (21, 5), (21, 4), (22, 4), (22, 3), (23, 3), (24, 3), (24, 2), (25, 2)]
    for i, (c, r) in enumerate(stair):
        taken.add((c, r)); out.append((c, r, 1.0))
    for c in range(15, 28):
        for r in range(2, 8):
            if (c, r) in taken: continue
            line = 7 - (c - 17) * 5 / 8  # the row the stair is on at this column
            d = abs(r - line)
            if d > 2.6: continue
            if rnd.random() < 0.62 - d * 0.2:
                out.append((c, r, round(max(0.06, 0.34 - d * 0.1) * (0.6 + rnd.random() * 0.6), 2)))
    return "".join(f'<rect x="{c * CELL}" y="{r * CELL}" width="{CELL}" height="{CELL}" fill="#ffffff" fill-opacity="{o}"/>' for c, r, o in out)


def header(name=True):
    lock = (f'<g transform="translate(150 196)"><path transform="scale(0.36)" d="{D}" fill="#ffffff" fill-rule="evenodd"/>'
            + (f'<text x="142" y="86" font-family="Sora" font-weight="800" font-size="92" letter-spacing="5" fill="#ffffff">DOKEX</text>' if name else "") + "</g>")
    return f'''<!doctype html><meta charset="utf-8"><style>@font-face{{font-family:Sora;src:url({FONT});font-weight:100 800}}html,body{{margin:0;background:#050505}}svg{{display:block}}</style>
<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
<defs>
  <pattern id="grid" width="{CELL}" height="{CELL}" patternUnits="userSpaceOnUse"><path d="M{CELL} 0 H0 V{CELL}" fill="none" stroke="#ffffff" stroke-opacity="0.06" stroke-width="1"/></pattern>
  <radialGradient id="light" cx="1120" cy="210" r="620" gradientUnits="userSpaceOnUse"><stop stop-color="#ffffff" stop-opacity="0.10"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
  <linearGradient id="edge" x1="0" y1="0" x2="{W}" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#050505"/><stop offset="0.08" stop-color="#050505" stop-opacity="0"/><stop offset="0.94" stop-color="#050505" stop-opacity="0"/><stop offset="1" stop-color="#050505"/></linearGradient>
</defs>
<rect width="{W}" height="{H}" fill="#070707"/>
<rect width="{W}" height="{H}" fill="url(#light)"/>
<rect width="{W}" height="{H}" fill="url(#grid)"/>
{climb()}
<rect width="{W}" height="{H}" fill="url(#edge)"/>
{lock}
</svg>'''


def picture():
    # the mark at half the picture's width, so a round crop leaves air around it
    return f'''<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#070707}}svg{{display:block}}</style>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="-150 -150 600 600"><rect x="-150" y="-150" width="600" height="600" fill="#070707"/><path d="{D}" fill="#ffffff" fill-rule="evenodd"/></svg>'''


out = sys.argv[1]
open(out + "/dokex-banner.html", "w").write(header(True))
open(out + "/dokex-banner-notext.html", "w").write(header(False))
open(out + "/dokex-pfp.html", "w").write(picture())
print("written")
