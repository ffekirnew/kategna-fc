"""Draw the Kategna FC brand kit as plain SVG, with all lettering converted to outlines.

    python crest.py <fonts dir> <output dir>

The fonts dir holds ethiopic.ttf (Noto Sans Ethiopic, variable) and familjen.ttf
(Familjen Grotesk, variable). Every file is drawn from the same parts: the faceted wolf
face, the Breakout roundel and the name. See README.md in this folder for what each is for.
"""

import math
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONTS, OUT = Path(sys.argv[1]), Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)

RED, RED_DARK, RED_MID, RED_LIGHT = "#d0342c", "#8f1f1a", "#b52a23", "#e8573f"
BONE, COAL, WHITE = "#fbf6ec", "#1b1515", "#ffffff"

# --- the faceted face --------------------------------------------------------------
# Facets for the left half (mirrored for the right), each with a tone: 0 lit .. 2 shaded.
MESH_LEFT = [
    ([(56, 20), (70, 60), (54, 104)], 2),
    ([(56, 20), (94, 84), (70, 60)], 1),
    ([(70, 60), (94, 84), (54, 104)], 1),
    ([(62, 40), (86, 82), (62, 95)], "white"),
    ([(92, 80), (100, 80), (100, 110)], 1),
    ([(92, 80), (100, 110), (80, 98)], 0),
    ([(54, 100), (92, 80), (80, 98)], 2),
    ([(54, 100), (80, 98), (64, 132)], 1),
    ([(80, 98), (100, 110), (86, 134)], 0),
    ([(80, 98), (86, 134), (64, 132)], 2),
    ([(100, 110), (100, 128), (86, 134)], 1),
    ([(64, 132), (86, 134), (88, 176)], 2),
    ([(86, 134), (93, 170), (88, 176)], 2),
    ([(88, 176), (93, 170), (100, 178), (100, 186)], 2),
    ([(64, 132), (82, 128), (90, 162), (88, 176)], "white"),
    ([(86, 134), (100, 128), (100, 178), (93, 170)], "muzzle"),
]
OUTLINE = [(56, 20), (94, 84), (100, 80), (106, 84), (144, 20), (146, 104), (136, 132),
           (112, 176), (100, 186), (88, 176), (64, 132), (54, 104)]
NOSE, EYES = [(92, 168), (108, 168), (100, 181)], [[(72, 112), (90, 106), (87, 118)], [(128, 112), (110, 106), (113, 118)]]

# How the face is coloured: lit and shaded tones for each side, the muzzle, the white
# cheeks and inner ears, and the eyes and nose.
RED_FACE = {"light": [RED_LIGHT, RED, RED_MID], "dark": [RED, RED_MID, RED_DARK],
            "muzzle": (RED_MID, RED_DARK), "cheek": "#eadcc6", "features": COAL}
BONE_FACE = {"light": [BONE, "#f1e8d8", "#e6dccb"], "dark": ["#f1e8d8", "#e6dccb", "#d6c8b2"],
             "muzzle": ("#e2d5c0", "#d6c8b2"), "cheek": WHITE, "features": RED_DARK}


def _pts(pts, s, dx, dy):
    return " ".join(f"{dx + x * s:.2f},{dy + y * s:.2f}" for x, y in pts)


def _mirror(pts):
    return [(200 - x, y) for x, y in pts]


def face(s, dx, dy, halo, halo_colour, pal=RED_FACE):
    """The faceted head in colour. A halo in the ground colour opens a gap where it crosses a rim."""
    P = lambda pts: _pts(pts, s, dx, dy)  # noqa: E731
    out = []
    if halo:
        out.append(f'<polygon points="{P(OUTLINE)}" fill="{halo_colour}" stroke="{halo_colour}" stroke-width="{halo:.2f}" stroke-linejoin="round"/>')
    for pts, t in MESH_LEFT:
        for poly, right in ((pts, False), (_mirror(pts), True)):
            if t == "white":
                c = pal["cheek"]
            elif t == "muzzle":
                c = pal["muzzle"][right]
            else:
                c = pal["dark" if right else "light"][t]
            out.append(f'<polygon points="{P(poly)}" fill="{c}" stroke="{c}" stroke-width="0.5" stroke-linejoin="round"/>')
    out += [f'<polygon points="{P(f)}" fill="{pal["features"]}"/>' for f in [NOSE, *EYES]]
    return "\n  ".join(out)


def face_mask(s, dx, dy, halo):
    """The head for a one-colour mark, as mask content: white prints, black is cut out."""
    P = lambda pts: _pts(pts, s, dx, dy)  # noqa: E731
    # the inner ear, and the white cheek pushed just past the jaw so no sliver of the edge is left
    cuts = [[(62, 40), (86, 82), (62, 95)], [(64, 132), (82, 128), (90, 162), (88, 176), (82, 182), (58, 136)]]
    out = []
    if halo:
        out.append(f'<polygon points="{P(OUTLINE)}" fill="black" stroke="black" stroke-width="{halo:.2f}" stroke-linejoin="round"/>')
    out.append(f'<polygon points="{P(OUTLINE)}" fill="white"/>')
    for c in cuts:
        out += [f'<polygon points="{P(c)}" fill="black"/>', f'<polygon points="{P(_mirror(c))}" fill="black"/>']
    out += [f'<polygon points="{P(e)}" fill="black"/>' for e in EYES]
    # a thin cut above the nose, so the tip of the muzzle still reads
    out.append(f'<polyline points="{P([(91, 165), (109, 165)])}" fill="none" stroke="black" stroke-width="{2.6 * s:.2f}" stroke-linecap="round"/>')
    return "\n    ".join(out)


# --- lettering as outlines ---------------------------------------------------------------


def instance(path: Path, **axes) -> TTFont:
    return instantiateVariableFont(TTFont(path), axes)


ETHIOPIC = instance(FONTS / "ethiopic.ttf", wght=900, wdth=100)
LATIN = instance(FONTS / "familjen.ttf", wght=700)


def glyph_run(font: TTFont, text: str, size: float, tracking: float = 0.0):
    """Each character's outline in font units, its advance in px, and the px-per-unit scale."""
    cmap, glyphs, hmtx = font.getBestCmap(), font.getGlyphSet(), font["hmtx"]
    k = size / font["head"].unitsPerEm
    run = []
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(pen)
        run.append((pen.getCommands(), hmtx[name][0] * k + tracking, k))
    return run


def line_text(runs, x, y, anchor="start") -> str:
    """Set glyphs on a straight baseline at y, starting at x (or centred on it)."""
    items = [g for run in runs for g in run]
    total = sum(a for _, a, _ in items)
    pos = x - total / 2 if anchor == "middle" else x
    out = []
    for d, adv, k in items:
        if d:
            out.append(f'<path d="{d}" transform="translate({pos:.2f} {y:.2f}) scale({k:.5f} {-k:.5f})"/>')
        pos += adv
    return "\n    ".join(out)


def arc_text(runs, cx, cy, r) -> str:
    """Set glyphs upright along the bottom of a circle, centred, baseline on radius r."""
    items = [g for run in runs for g in run]
    s = -sum(a for _, a, _ in items) / 2
    out = []
    for d, adv, k in items:
        theta = math.pi / 2 - (s + adv / 2) / r  # moving left to right along the bottom
        x, y = cx + r * math.cos(theta), cy + r * math.sin(theta)
        if d:
            out.append(
                f'<path d="{d}" transform="translate({x:.2f} {y:.2f}) rotate({math.degrees(theta - math.pi / 2):.2f}) '
                f'translate({-adv / 2:.2f} 0) scale({k:.5f} {-k:.5f})"/>'
            )
        s += adv
    return "\n    ".join(out)


RING_NAME = arc_text([glyph_run(ETHIOPIC, "ቃተኛ", 18.5, 0.6), glyph_run(LATIN, "  ·  ", 13), glyph_run(LATIN, "KATEGNA FC", 13, 2.2)], 100, 112, 71)


def wordmark_runs(scale=1.0):
    return [glyph_run(ETHIOPIC, "ቃተኛ", 96 * scale, 2 * scale)], [glyph_run(LATIN, "KATEGNA FC", 25 * scale, 7.5 * scale)]


# --- the parts, in a 200 x 200 box ---------------------------------------------------------
# A scheme colours the roundel: its ground, rim, name, and the face's palette.
SCHEMES = {
    "colour": {"ground": BONE, "rim": RED_DARK, "name": RED_DARK, "face": RED_FACE},
    "dark": {"ground": COAL, "rim": RED, "name": BONE, "face": RED_FACE},
    "red": {"ground": RED, "rim": RED_DARK, "name": BONE, "face": BONE_FACE},
}


def crest_body(scheme) -> str:
    c = SCHEMES[scheme]
    return (f'<circle cx="100" cy="112" r="84" fill="{c["ground"]}" stroke="{c["rim"]}" stroke-width="8"/>\n'
            f'  <g fill="{c["name"]}">\n    {RING_NAME}\n  </g>\n  {face(0.9, 10, -16, 9, c["ground"], c["face"])}')


def icon_body(scheme) -> str:
    c = SCHEMES[scheme]
    return (f'<circle cx="100" cy="116" r="80" fill="{c["ground"]}" stroke="{c["rim"]}" stroke-width="12"/>\n'
            f'  {face(1.04, -4, -18, 10, c["ground"], c["face"])}')


def crest_mono(colour, uid) -> str:
    return (f'<mask id="{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">\n'
            f'    <circle cx="100" cy="112" r="84" fill="none" stroke="white" stroke-width="8"/>\n'
            f'    <g fill="white">\n    {RING_NAME}\n    </g>\n    {face_mask(0.9, 10, -16, 9)}\n  </mask>\n'
            f'  <rect width="200" height="200" fill="{colour}" mask="url(#{uid})"/>')


def icon_mono(colour, uid) -> str:
    return (f'<mask id="{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">\n'
            f'    <circle cx="100" cy="116" r="80" fill="none" stroke="white" stroke-width="12"/>\n'
            f'    {face_mask(1.04, -4, -18, 10)}\n  </mask>\n'
            f'  <rect width="200" height="200" fill="{colour}" mask="url(#{uid})"/>')


def svg(w, h, body, label="Kategna FC") -> str:
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" role="img" aria-label="{label}">\n  {body}\n</svg>\n'


def place(body, x, y, size) -> str:
    """A 200 x 200 part drawn at (x, y), size wide."""
    return f'<g transform="translate({x:g} {y:g}) scale({size / 200:g})">\n  {body}\n  </g>'


files: dict[str, str] = {}

# Crests and icons in every scheme, plus one-colour versions for print and embroidery.
for scheme in SCHEMES:
    files[f"crest-{scheme}.svg"] = svg(200, 200, crest_body(scheme))
    files[f"icon-{scheme}.svg"] = svg(200, 200, icon_body(scheme))
for name, colour in (("red", RED), ("black", COAL), ("white", WHITE)):
    files[f"crest-mono-{name}.svg"] = svg(200, 200, crest_mono(colour, f"m-crest-{name}"))
    files[f"icon-mono-{name}.svg"] = svg(200, 200, icon_mono(colour, f"m-icon-{name}"))

# The head on its own, for patches, stickers and anywhere the roundel is too much.
files["head.svg"] = svg(200, 200, f'<g transform="translate(0 -2)">{face(1, 0, 0, 0, BONE)}</g>')
files["head-bone.svg"] = svg(200, 200, f'<g transform="translate(0 -2)">{face(1, 0, 0, 0, BONE, BONE_FACE)}</g>')

# The name: ቃተኛ over KATEGNA FC.
geez, latin = wordmark_runs()
gw, lw = sum(a for r in geez for _, a, _ in r), sum(a for r in latin for _, a, _ in r) - 7.5
ww = max(gw, lw) + 8
for name, (g, l) in (("colour", (RED_DARK, COAL)), ("red", (RED, RED)), ("black", (COAL, COAL)), ("white", (WHITE, WHITE))):
    files[f"wordmark-{name}.svg"] = svg(ww, 150, f'<g fill="{g}">\n    {line_text(geez, ww / 2, 92, "middle")}\n  </g>\n  '
                                        f'<g fill="{l}">\n    {line_text(latin, ww / 2 + 3.75, 138, "middle")}\n  </g>')

# Lockups: crest beside the name (headers, letterheads) and crest above it (shirts, posters).
hw = 216 + ww
for name, crest, (g, l) in (("colour", crest_body("colour"), (RED_DARK, COAL)),
                            ("dark", crest_body("dark"), (BONE, BONE)),
                            ("white", crest_mono(WHITE, "m-lock-white"), (WHITE, WHITE))):
    files[f"lockup-horizontal-{name}.svg"] = svg(
        hw, 200, f'{place(crest, 0, 0, 200)}\n  <g transform="translate(214 30)">\n  <g fill="{g}">\n    {line_text(geez, ww / 2, 92, "middle")}\n  </g>\n  '
                 f'<g fill="{l}">\n    {line_text(latin, ww / 2 + 3.75, 138, "middle")}\n  </g>\n  </g>')
sg, sl = wordmark_runs(0.62)
sw = max(sum(a for r in sg for _, a, _ in r), 260)
files["lockup-stacked-colour.svg"] = svg(sw, 340, f'{place(crest_body("colour"), sw / 2 - 110, 0, 220)}\n  '
                                         f'<g fill="{RED_DARK}">\n    {line_text(sg, sw / 2, 286, "middle")}\n  </g>\n  '
                                         f'<g fill="{COAL}">\n    {line_text(sl, sw / 2 + 2.3, 326, "middle")}\n  </g>')

# App icons: the mark on a square ground (phones crop it to their own rounded shape).
for name, ground, scheme in (("bone", BONE, "colour"), ("red", RED, "red"), ("dark", COAL, "dark")):
    files[f"app-icon-{name}.svg"] = svg(200, 200, f'<rect width="200" height="200" fill="{ground}"/>\n  {place(icon_body(scheme), 20, 22, 160)}')

# Android crops app icons to a circle, squircle or teardrop: a maskable icon keeps the mark
# inside the middle 60%, the safe zone every crop leaves alone.
files["app-icon-maskable.svg"] = svg(200, 200, f'<rect width="200" height="200" fill="{BONE}"/>\n  {place(icon_body("colour"), 38, 40, 124)}')

# A banner for the Telegram group, WhatsApp and social profiles (3:1).
files["banner.svg"] = svg(1500, 500, f'''<defs>
    <radialGradient id="glow" cx="30%" cy="0%" r="95%">
      <stop offset="0" stop-color="#7a1712"/><stop offset="0.5" stop-color="#3d0d0b"/><stop offset="1" stop-color="#120b0b"/>
    </radialGradient>
  </defs>
  <rect width="1500" height="500" fill="url(#glow)"/>
  {place(crest_body("dark"), 120, 70, 360)}
  <g transform="translate(560 150) scale(1.55)">
  <g fill="{BONE}">
    {line_text(geez, 0, 92)}
  </g>
  <g fill="#ffb3a6">
    {line_text(latin, 4, 138)}
  </g>
  </g>''')

for path, body in files.items():
    (OUT / path).write_text(body)

# The names the site already uses.
for alias, source in (("crest.svg", "crest-colour.svg"), ("icon.svg", "icon-colour.svg"), ("app-icon.svg", "app-icon-bone.svg")):
    (OUT / alias).write_text(files[source])
print(len(files), "files:", " ".join(sorted(files)))
