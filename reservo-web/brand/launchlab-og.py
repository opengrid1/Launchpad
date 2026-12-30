# The link-preview picture for Launchlab, 1200x630. Plain on purpose: the site's own dark ground, the mark and the
# name as one lockup in the middle, and the dots and violet light of the site's footer along the bottom.
# No added lines of text, no pictures of the site.
import sys
W, H = 1200, 630
FONT = "file:///home/user/Launchpad/.padbuild/pad-web/dist-lab/assets/sora-latin-wght-normal-DdqRvwsR.woff2"
MARK = "file:///home/user/Launchpad/pad-web/public/brand/launchlab-mark.png"
mark, gap, size = 132, 10, 124
dx = float(sys.argv[1]) if len(sys.argv) > 1 else -6.0      # corrections found by measuring the picture
dy = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
ny = float(sys.argv[3]) if len(sys.argv) > 3 else 2.5
def page(guides):
    g = f'<svg style="position:absolute;inset:0" width="{W}" height="{H}"><g stroke="#00ffa0" stroke-width="1" stroke-dasharray="4 4" fill="none"><path d="M{W / 2} 0 V{H} M0 {H / 2} H{W} M0 15 H{W} M0 {H - 15} H{W}"/></g></svg>' if guides else ""
    return f'''<html><head><style>
@font-face {{ font-family: Sora; src: url("{FONT}"); font-weight: 100 800; }}
body {{ margin: 0; }}
.og {{ position: relative; width: {W}px; height: {H}px; overflow: hidden; background: #0c0d12; }}
.dots {{ position: absolute; inset: 0; background-image: radial-gradient(circle, rgba(201,180,255,0.5) 1.800px, transparent 2.300px); background-size: 16px 16px; background-position: 4px 3px; -webkit-mask-image: linear-gradient(to top, #000 0, rgba(0,0,0,0.35) 26%, transparent 52%); mask-image: linear-gradient(to top, #000 0, rgba(0,0,0,0.35) 26%, transparent 52%); opacity: 0.55; }}
.light {{ position: absolute; left: 0; right: 0; bottom: 0; height: 150px; background: linear-gradient(to top, rgba(113,50,245,0.62) 0, rgba(113,50,245,0.2) 34%, rgba(113,50,245,0) 100%); }}
.lock {{ position: absolute; left: 0; top: 0; width: {W}px; height: {H}px; display: flex; align-items: center; justify-content: center; gap: {gap}px; transform: translate({dx}px, {dy}px); }}
#mark {{ width: {mark}px; height: {mark}px; flex: none; }}
#name {{ font: 700 {size}px/1 Sora; letter-spacing: -0.052em; color: #fff; white-space: nowrap; transform: translateY({ny}px); }}
</style></head><body><div class="og"><div class="dots"></div><div class="light"></div><div class="lock"><img id="mark" src="{MARK}"><div id="name">Launchlab</div></div>{g}</div></body></html>'''
open("og3.html", "w").write(page(False)); open("og3-guides.html", "w").write(page(True))
