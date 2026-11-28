"""Draw the Kategna FC "Breakout" crest as plain SVG, with the lettering as outlines.

Writes crest.svg (full crest with the name), icon.svg (the mark alone, for small sizes)
and app-icon.svg (the icon on a square ground, for phone home screens) to the output dir.
"""

import math
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONTS, OUT = Path(sys.argv[1]), Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)

RED, RED_DARK, RED_MID, RED_LIGHT = "#d0342c", "#8f1f1a", "#b52a23", "#e8573f"
BONE, COAL = "#fbf6ec", "#1b1515"
# the wolf's white cheeks and inner ears, a shade darker than the roundel so the head keeps its edge
CHEEK = "#eadcc6"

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
LIGHT, DARK = [RED_LIGHT, RED, RED_MID], [RED, RED_MID, RED_DARK]
OUTLINE = [(56, 20), (94, 84), (100, 80), (106, 84), (144, 20), (146, 104), (136, 132),
           (112, 176), (100, 186), (88, 176), (64, 132), (54, 104)]
FEATURES = [[(92, 168), (108, 168), (100, 181)], [(72, 112), (90, 106), (87, 118)], [(128, 112), (110, 106), (113, 118)]]


def face(s: float, dx: float, dy: float, halo: float) -> str:
    def P(pts):
        return " ".join(f"{dx + x * s:.2f},{dy + y * s:.2f}" for x, y in pts)

    def mirror(pts):
        return [(200 - x, y) for x, y in pts]

    def tone(t, right):
        if t == "white":
            return CHEEK
        if t == "muzzle":
            return RED_DARK if right else RED_MID
        return (DARK if right else LIGHT)[t]

    # A bone halo round the whole head: it opens a clean gap where the ears cross the rim.
    out = [f'<polygon points="{P(OUTLINE)}" fill="{BONE}" stroke="{BONE}" stroke-width="{halo:.2f}" stroke-linejoin="round"/>']
    for pts, t in MESH_LEFT:
        for poly, right in ((pts, False), (mirror(pts), True)):
            c = tone(t, right)
            out.append(f'<polygon points="{P(poly)}" fill="{c}" stroke="{c}" stroke-width="0.5" stroke-linejoin="round"/>')
    out += [f'<polygon points="{P(f)}" fill="{COAL}"/>' for f in FEATURES]
    return "\n  ".join(out)


# --- lettering as outlines along an arc ------------------------------------------------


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


def arc_text(runs, cx: float, cy: float, r: float) -> str:
    """Set glyphs upright along the bottom of a circle, centred, baseline on radius r."""
    items = [g for run in runs for g in run]
    total = sum(adv for _, adv, _ in items)
    s = -total / 2
    out = []
    for d, adv, k in items:
        mid = s + adv / 2
        theta = math.pi / 2 - mid / r  # moving left to right along the bottom
        x, y = cx + r * math.cos(theta), cy + r * math.sin(theta)
        rot = math.degrees(theta - math.pi / 2)
        if d:
            out.append(
                f'<path d="{d}" transform="translate({x:.2f} {y:.2f}) rotate({rot:.2f}) '
                f'translate({-adv / 2:.2f} 0) scale({k:.5f} {-k:.5f})"/>'
            )
        s += adv
    return "\n    ".join(out)


# --- the three files --------------------------------------------------------------------

name = arc_text(
    [
        glyph_run(ETHIOPIC, "ቃተኛ", 18.5, 0.6),
        glyph_run(LATIN, "  ·  ", 13),
        glyph_run(LATIN, "KATEGNA FC", 13, 2.2),
    ],
    100, 112, 71,
)

crest = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-label="Kategna FC">
  <circle cx="100" cy="112" r="84" fill="{BONE}" stroke="{RED_DARK}" stroke-width="8"/>
  <g fill="{RED_DARK}">
    {name}
  </g>
  {face(0.9, 10, -16, 9)}
</svg>
"""

icon_body = f"""<circle cx="100" cy="116" r="80" fill="{BONE}" stroke="{RED_DARK}" stroke-width="12"/>
  {face(1.04, -4, -18, 10)}"""
icon = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-label="Kategna FC">\n  {icon_body}\n</svg>\n'
app_icon = (
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">\n'
    f'  <rect width="200" height="200" fill="{BONE}"/>\n'
    f'  <g transform="translate(100 102) scale(0.8) translate(-100 -100)">\n  {icon_body}\n  </g>\n</svg>\n'
)

(OUT / "crest.svg").write_text(crest)
(OUT / "icon.svg").write_text(icon)
(OUT / "app-icon.svg").write_text(app_icon)
print("wrote", *(p.name for p in OUT.iterdir()))
