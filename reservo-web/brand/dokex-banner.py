# Dokex's X header, link-preview picture and profile picture, as pages that brand/dokex-banner.cjs turns into PNGs.
#
# One lockup is used everywhere: the mark exactly as tall as the name's capitals, standing on their baseline, a
# third of a capital's height away, the name in Geist at its heaviest. The pages set it with the `cap` unit, so the
# mark follows the letters whatever the size.
#
# The header is black with a fine grid. The lockup is on the left; on the right the mark stands again, large and
# faint, on the grid. A second header has the lockup alone in the centre. Everything that matters is inside x 100-1400 and y 90-410, which X
# keeps on every screen, and the lower left corner, where the profile picture overlaps the header, is empty.
# The link preview is the lockup alone, centred on the same ground.
import sys

FONT = "file:///home/user/Launchpad/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"
D = "M0 0 H200 V100 H100 V200 H200 V300 H0 Z M200 100 H300 V200 H200 Z"
MARK = f'<svg class="m" viewBox="0 0 300 300"><path d="{D}" fill="#fff" fill-rule="evenodd"/></svg>'
CSS = ("@font-face{font-family:Geist;src:url(" + FONT + ");font-weight:100 900}html,body{margin:0;background:#050505}"
       ".stage{position:relative;overflow:hidden}.stage>svg{display:block}"
       ".lock{position:absolute;white-space:nowrap;line-height:1;color:#fff;font-family:Geist;font-weight:900;letter-spacing:0.02em}"
       ".lock .m{height:1cap;width:1cap;margin-right:0.36cap;vertical-align:baseline}")


def ground(w, h, cell, light, squares=""):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
<defs>
  <pattern id="grid" width="{cell}" height="{cell}" patternUnits="userSpaceOnUse"><path d="M{cell} 0 H0 V{cell}" fill="none" stroke="#ffffff" stroke-opacity="0.06" stroke-width="1"/></pattern>
  <radialGradient id="light" cx="{light[0]}" cy="{light[1]}" r="{light[2]}" gradientUnits="userSpaceOnUse"><stop stop-color="#ffffff" stop-opacity="0.10"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
  <linearGradient id="edge" x1="0" y1="0" x2="{w}" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#050505"/><stop offset="0.08" stop-color="#050505" stop-opacity="0"/><stop offset="0.94" stop-color="#050505" stop-opacity="0"/><stop offset="1" stop-color="#050505"/></linearGradient>
</defs>
<rect width="{w}" height="{h}" fill="#070707"/><rect width="{w}" height="{h}" fill="url(#light)"/><rect width="{w}" height="{h}" fill="url(#grid)"/>
{squares}<rect width="{w}" height="{h}" fill="url(#edge)"/>
</svg>'''


def echo(x=1000, y=100, module=100):
    """The mark again, large and faint, standing on the grid: its outline, and a breath of light inside it."""
    t = f'transform="translate({x} {y}) scale({module / 100})"'
    return (f'<path class="sq" {t} d="{D}" fill="#ffffff" fill-opacity="0.045" fill-rule="evenodd"/>'
            f'<path {t} d="{D}" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="{100 / module * 1.5}"/>')


def header(name=True, art=True):
    # with the faint mark on the right, the lockup is on the left, its middle on the header's middle line;
    # without it, the lockup is alone in the centre
    if art:
        lock = f'<div class="lock" style="left:150px;top:250px;font-size:112px;transform:translateY(-50%)">{MARK}{"DOKEX" if name else ""}</div>'
    else:
        lock = f'<div class="lock" style="left:calc(50% + 0.01em);top:250px;font-size:124px;transform:translate(-50%,-50%)">{MARK}DOKEX</div>'
    return f'<!doctype html><meta charset="utf-8"><style>{CSS}</style><div class="stage" style="width:1500px;height:500px">{ground(1500, 500, 50, (1120, 210, 620) if art else (750, 250, 700), echo() if art else "")}{lock}</div>'


def preview():
    lock = f'<div class="lock" style="left:calc(50% + 0.01em);top:50%;font-size:150px;transform:translate(-50%,-50%)">{MARK}DOKEX</div>'
    return f'<!doctype html><meta charset="utf-8"><style>{CSS}</style><div class="stage" style="width:1200px;height:630px">{ground(1200, 630, 60, (600, 315, 640))}{lock}</div>'


def picture():
    # the mark at half the picture's width, so a round crop leaves air around it
    return f'''<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#070707}}svg{{display:block}}</style>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="-150 -150 600 600"><rect x="-150" y="-150" width="600" height="600" fill="#070707"/><path d="{D}" fill="#ffffff" fill-rule="evenodd"/></svg>'''


out = sys.argv[1]
open(out + "/dokex-banner.html", "w").write(header(True))
open(out + "/dokex-banner-notext.html", "w").write(header(False))
open(out + "/dokex-banner-plain.html", "w").write(header(True, art=False))
open(out + "/dokex-og.html", "w").write(preview())
open(out + "/dokex-pfp.html", "w").write(picture())
print("written")
