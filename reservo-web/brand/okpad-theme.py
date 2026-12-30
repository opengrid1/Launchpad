# Writes src/skins/okpad.css: Okpad's colours on top of Launchlab's layout rules.
#
# Okpad is black and white, with no colour of its own: white on black, black on white. Launchlab's stylesheet names most colours as variables, which are
# set here by hand; the rest it writes directly (the violet of a glow, a gradient, a shadow). Each rule that does
# is repeated here under .skin-okpad with only those declarations, the violet turned to white or a light grey where
# it is bright and to a dark grey where it is dark or dull. Run again whenever launchlab.css changes:
#   python3 pad-web/brand/okpad-theme.py
import re, colorsys, os
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "src", "skins", "launchlab.css")
OUT = os.path.join(HERE, "..", "src", "skins", "okpad.css")

HEAD = '''/*
 * Okpad. Launchlab's pages in black and white, for X Layer.
 * Written by brand/okpad-theme.py: change it there, not here.
 * The page carries both .skin-launchlab (the layout) and .skin-okpad (these colours).
 */
.skin-okpad {
  --bg: #f4f4f1;
  --panel: #ffffff;
  --panel-2: #eeeeea;
  --panel-3: #e2e2dd;
  --line: rgba(10, 10, 10, 0.1);
  --line-2: rgba(10, 10, 10, 0.18);
  --ink: #0b0b0b;
  --ink-2: #4a4a48;
  --ink-3: #8a8a86;
  --accent: #0b0b0b;
  --accent-ink: #ffffff;
  --accent-text: #0b0b0b;
  --accent-fill: #0b0b0b;
  --accent-soft: #e9e9e5;
  --night: #0a0a0a;
  --night-2: #181818;
  --lilac: #ffffff;
  --up: #07996a;
  --up-soft: #e2f6ee;
  --down: #df2f4f;
  --down-soft: #fde8ec;
  --warn: #a86200;
  --display: "Sora Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", ui-sans-serif, system-ui, sans-serif;
  --sans: "Plus Jakarta Sans Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", ui-sans-serif, system-ui, sans-serif;
}
.skin-okpad[data-theme="dark"] {
  --bg: #070707;
  --panel: #111111;
  --panel-2: #181818;
  --panel-3: #232323;
  --line: rgba(255, 255, 255, 0.08);
  --line-2: rgba(255, 255, 255, 0.14);
  --ink: #f4f4f2;
  --ink-2: #a8a8a4;
  --ink-3: #747470;
  --accent: #ffffff;
  --accent-ink: #0b0b0b;
  --accent-text: #ffffff;
  --accent-fill: #ffffff;
  --accent-soft: rgba(255, 255, 255, 0.12);
}
'''

TAIL = '''
/* By hand. The bar and the hero are dark in both themes, so what is pressed there is white with black words.
   Elsewhere a main button is black on the light theme and white on the dark one. */
.skin-okpad .lab-cta, .skin-okpad .lab-hero-cta .btn.primary, .skin-okpad .lab-hero-cta { background: #ffffff; color: #0b0b0b; box-shadow: none; }
.skin-okpad .lab-cta:hover, .skin-okpad .lab-hero-cta .btn.primary:hover, .skin-okpad .lab-hero-cta:hover { background: #dcdcdc; color: #0b0b0b; box-shadow: none; }
.skin-okpad .lab-cta svg, .skin-okpad .lab-hero-cta svg { color: #0b0b0b; }
.skin-okpad .btn.primary { background: #0b0b0b; color: #ffffff; box-shadow: none; }
.skin-okpad .btn.primary:hover:not(:disabled) { background: #2a2a2a; color: #ffffff; box-shadow: none; }
.skin-okpad[data-theme="dark"] .btn.primary { background: #ffffff; color: #0b0b0b; }
.skin-okpad[data-theme="dark"] .btn.primary:hover:not(:disabled) { background: #dcdcdc; color: #0b0b0b; }
.skin-okpad .lab-top-in { background: #0e0e0e; }
.skin-okpad[data-theme="dark"] .lab-top-in { background: #161616; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.07); }
.skin-okpad[data-theme="dark"] .lab-top-in.scrolled { background: #1c1c1c; }
.skin-okpad[data-theme="dark"] .lab-foot { background: #0d0d0d; }
/* The hero and the footer: flat black with a fine grid and one soft light, in place of a glow that fades to white. */
.skin-okpad .lab-hero, .skin-okpad[data-theme="dark"] .lab-hero {
  background:
    radial-gradient(820px 340px at 84% -18%, rgba(255, 255, 255, 0.13), transparent 62%),
    linear-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px) 0 0 / 44px 44px,
    linear-gradient(90deg, rgba(255, 255, 255, 0.045) 1px, transparent 1px) 0 0 / 44px 44px,
    #0a0a0a !important;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08) !important;
}
.skin-okpad .lab-foot-stage, .skin-okpad[data-theme="dark"] .lab-foot-stage {
  background:
    radial-gradient(700px 300px at 8% 118%, rgba(255, 255, 255, 0.10), transparent 62%),
    linear-gradient(rgba(255, 255, 255, 0.04) 1px, transparent 1px) 0 0 / 44px 44px,
    linear-gradient(90deg, rgba(255, 255, 255, 0.04) 1px, transparent 1px) 0 0 / 44px 44px,
    #0a0a0a !important;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08) !important;
}
/* Where a picture goes in the launch form: a dotted sheet, dark or light with the theme. */
.skin-okpad .lab-wiz-art { background: radial-gradient(rgba(10, 10, 10, 0.16) 1px, transparent 1.6px) 0 0 / 16px 16px, linear-gradient(160deg, #f3f3f0, #e4e4df) !important; }
.skin-okpad[data-theme="dark"] .lab-wiz-art { background: radial-gradient(rgba(255, 255, 255, 0.16) 1px, transparent 1.6px) 0 0 / 16px 16px, linear-gradient(160deg, #1b1b1b, #0d0d0d) !important; }
.skin-okpad .lab-wiz-art small { color: var(--ink-2) !important; }
/* The three themes in Settings, each shown as what it is. */
.skin-okpad .lab-theme-stage, .skin-okpad .lab-theme.is-light .lab-theme-stage { background: #f4f4f1 !important; }
.skin-okpad .lab-theme.is-dark .lab-theme-stage { background: #0a0a0a !important; }
.skin-okpad .lab-theme.is-auto .lab-theme-stage { background: linear-gradient(90deg, #f4f4f1 0 50%, #0a0a0a 50% 100%) !important; }
.skin-okpad .lab-theme.is-auto .lab-theme-name { background: var(--panel-3) !important; color: var(--ink) !important; text-shadow: none !important; }
.skin-okpad .lab-theme.is-light .lab-theme-name { background: #ffffff !important; color: #0b0b0b !important; }
.skin-okpad .lab-theme.is-dark .lab-theme-name { background: #0b0b0b !important; color: #f4f4f2 !important; }
.skin-okpad .lab-theme.is-auto .lab-theme-stage::after { display: none !important; }
/* The mark is white with nothing around it: on a light ground it is drawn as its opposite. */
.skin-okpad .lab-theme-stage .lab-mark { mix-blend-mode: difference; }
/* The lockup in the bar, as on the banner: the name in Geist at its heaviest, in capitals, and the mark exactly as
   tall as those capitals, on their baseline, a third of a capital away. (16px and so on are for a browser without
   the cap unit.) */
.skin-okpad .lab-brand { font: 900 28px/1 "Geist Variable", var(--display); align-items: baseline; gap: 0.36cap; height: auto; padding: 12px 8px 12px 4px; }
/* clip, not hidden: a box that hides its overflow stands on its bottom edge and not on its letters' baseline */
.skin-okpad .lab-word { font: inherit; text-transform: uppercase; letter-spacing: 0.02em; overflow: clip; }
.skin-okpad .lab-top .lab-mark, .skin-okpad .lab-brand .lab-mark { width: 20px; height: 20px; width: 1cap; height: 1cap; border-radius: 0; }
.skin-okpad .lab-top-in.pinned .lab-word { margin-left: -0.36cap; }
@media (max-width: 720px) { .skin-okpad .lab-brand { font-size: 24px; } .skin-okpad .lab-top .lab-mark, .skin-okpad .lab-brand .lab-mark { width: 17px; height: 17px; width: 1cap; height: 1cap; } }
@media (max-width: 360px) { .skin-okpad .lab-brand { font-size: 21px; } }
/* The large name in the footer is set in the same face. */
.skin-okpad .lab-foot-mark { font-family: "Geist Variable", var(--display); }
/* The light that follows the pointer along the bar: fainter, so it reads as a sheen and not as fog. */
.skin-okpad .lab-glow { opacity: calc(var(--go, 0) * 0.45); }
/* Cards: a hairline that brightens under the pointer. */
.skin-okpad[data-theme="dark"] .lab-coincard { box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08); }
.skin-okpad[data-theme="dark"] .lab-coincard:hover { box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.26); }
.skin-okpad .lab-coincard:hover { box-shadow: 0 0 0 1px rgba(10, 10, 10, 0.3), 0 16px 32px -18px rgba(10, 10, 10, 0.3); }
/* Shares by pair on Analytics: the chain's own coin is the page's ink. */
.skin-okpad .ls-shares { --c0: #0b0b0b; }
.skin-okpad[data-theme="dark"] .ls-shares { --c0: #f4f4f2; }
.skin-okpad .lab-mark { filter: none; }
.skin-okpad ::selection { background: #0b0b0b; color: #ffffff; }
.skin-okpad[data-theme="dark"] ::selection { background: #ffffff; color: #0b0b0b; }

/* The language, in the bar: a pill like the network's, and a short list under it. The bar is dark in both themes. */
.skin-okpad .lab-langpick { position: relative; flex: none; }
.skin-okpad .lab-langbtn { display: flex; align-items: center; gap: 6px; height: 40px; padding: 0 12px; border: 0; border-radius: 999px; background: rgba(255, 255, 255, 0.08); color: #f4f4f2; font: 600 13px var(--sans); cursor: pointer; transition: background 0.15s ease; }
.skin-okpad .lab-langbtn:hover, .skin-okpad .lab-langbtn.on { background: rgba(255, 255, 255, 0.15); }
.skin-okpad .lab-langbtn svg:first-child { width: 17px; height: 17px; }
.skin-okpad .lab-langlist { position: fixed; z-index: 400; min-width: 150px; padding: 6px; border-radius: 16px; background: var(--panel); border: 1px solid var(--line-2); box-shadow: var(--sh-2); display: grid; gap: 2px; }
.skin-okpad .lab-langlist button { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 40px; padding: 0 12px; border: 0; border-radius: 11px; background: transparent; color: var(--ink); font: 600 14px var(--sans); cursor: pointer; text-align: left; }
.skin-okpad .lab-langlist button:hover { background: var(--panel-2); }
.skin-okpad .lab-langlist button.on { background: var(--accent-soft); }
@media (max-width: 720px) {
  .skin-okpad .lab-langbtn { height: 36px; padding: 0 9px; gap: 4px; }
  .skin-okpad .lab-langbtn > svg:last-child { display: none; }
}
@media (max-width: 400px) { .skin-okpad .lab-langbtn span { display: none; } .skin-okpad .lab-langbtn { width: 36px; padding: 0; justify-content: center; } }
/* Narrower still, the button leaves the bar and the language is a row of the menu. */
.skin-okpad .lab-menu a.lab-lang { display: none; }
@media (max-width: 360px) { .skin-okpad .lab-langpick { display: none; } .skin-okpad .lab-menu a.lab-lang { display: flex; } }
/* The language switch: in the menu it is one more row; in the footer, a quiet link. */
.skin-okpad .lab-foot-soc a.lab-foot-lang { width: auto; height: 36px; padding: 0 12px; display: inline-flex; flex-direction: row; align-items: center; gap: 7px; white-space: nowrap; font: 600 13.5px var(--sans); color: inherit; }
.skin-okpad .lab-foot-soc a.lab-foot-lang svg { width: 16px; height: 16px; flex: none; }
/* On a phone the bar turns into the board's sort tabs once the page is scrolled: the language button gives them its room. */
@media (max-width: 720px) { .skin-okpad .lab-top-in.pinned .lab-langpick { display: none; } }
/* Chinese sets tighter than Latin: a little more air between lines, and no negative tracking on headings. */
.skin-okpad:lang(zh-CN) body { line-height: 1.6; }
.skin-okpad:lang(zh-CN) h1, .skin-okpad:lang(zh-CN) h2, .skin-okpad:lang(zh-CN) h3, .skin-okpad:lang(zh-CN) .lab-word { letter-spacing: 0; }
'''


def parse(c):
    c = c.lower()
    if c.startswith("#"):
        h = c[1:]
        if len(h) == 3: h = "".join(x * 2 for x in h)
        return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], None
    n = [float(x) for x in re.findall(r"[\d.]+", c)]
    return [x / 255 for x in n[:3]], (n[3] if len(n) > 3 else None)


def violet(c):
    (r, g, b), _ = parse(c)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    # violet, and the blue-tinted charcoal Launchlab's dark theme is built from
    return 215 <= h * 360 <= 300 and s > 0.07


def remap(c):
    (r, g, b), a = parse(c)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if s > 0.45 and l >= 0.3:  # a bright violet: white, or a light grey for its darker steps
        r = g = b = min(1.0, 0.5 + (l - 0.3) * 1.1)
    else:  # dark or dull: grey of the same lightness, a touch darker where it was a night-violet
        k = l * (0.82 if l < 0.3 else 1)
        r = g = b = k
    v = [round(x * 255) for x in (r, g, b)]
    return f"rgba({v[0]}, {v[1]}, {v[2]}, {a:g})" if a is not None else "#%02x%02x%02x" % tuple(v)


COLOUR = r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([\d, .]+\)"
css = re.sub(r"/\*.*?\*/", "", open(SRC).read(), flags=re.S)
out, count = [], 0


def rules(text, wrap=None):
    """Top-level rules of a stylesheet, and the rules inside its @media blocks."""
    global count
    i = 0
    while i < len(text):
        j = text.find("{", i)
        if j < 0: break
        sel = text[i:j].strip()
        depth, k = 1, j + 1
        while depth and k < len(text):
            depth += text[k] == "{"; depth -= text[k] == "}"; k += 1
        body = text[j + 1:k - 1]
        if sel.startswith("@media") or sel.startswith("@supports"):
            before = len(out)
            rules(body, sel)
            if len(out) > before: out.insert(before, sel + " {"); out.append("}")
        elif not sel.startswith("@") and ".skin-launchlab" in sel:
            keep = []
            for decl in body.split(";"):
                if ":" not in decl: continue
                prop = decl.split(":", 1)[0].strip()
                if prop.startswith("--"): continue  # the variables are set by hand above
                found = [c for c in re.findall(COLOUR, decl) if violet(c)]
                if found: keep.append(re.sub(COLOUR, lambda m: remap(m.group(0)) if violet(m.group(0)) else m.group(0), decl.strip()))
            if keep:
                count += 1
                out.append(("  " if wrap else "") + sel.replace(".skin-launchlab", ".skin-okpad") + " { " + "; ".join(keep) + "; }")
        i = k


rules(css)
open(OUT, "w").write(HEAD + "\n/* Launchlab's violet, rule by rule. */\n" + "\n".join(out) + "\n" + TAIL)
print("rules repeated with new colours:", count, "| written", os.path.relpath(OUT))
