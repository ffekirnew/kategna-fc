"""The /next_match picture: a portrait match card in the club's floodlit-red style (see
brand/README.md), drawn with Pillow from the same league data and availability as the text.

Text is Familjen Grotesk, the brand's typeface (assets/, SIL Open Font License), and our side
is the dark crest. The other team has no badge on the league page, so it gets a monogram.
"""

from datetime import datetime
from functools import cache
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from kategna import matchday

ASSETS = Path(__file__).parent / "assets"
W, H = 1080, 1350
BONE = (251, 246, 236)
PINK = (245, 179, 168)
MUTED = (196, 160, 152)
RED = (226, 64, 52)
PANEL = (255, 255, 255, 14)
LINE = (255, 255, 255, 34)
RESULT = {"W": (52, 168, 83), "D": (150, 140, 136), "L": (214, 58, 46)}
STATUS = [("in", "IN", (52, 168, 83)), ("maybe", "MAYBE", (232, 170, 40)), ("out", "OUT", (214, 58, 46))]
NOT_SET = (110, 96, 92)


@cache
def font(size: int, weight: str = "Bold") -> ImageFont.FreeTypeFont:
    f = ImageFont.truetype(str(ASSETS / "FamiljenGrotesk.ttf"), size)
    f.set_variation_by_name(weight)
    return f


def background() -> Image.Image:
    """The banner's floodlight: a red glow from the top fading to near black."""
    small = Image.new("RGB", (W // 10, H // 10))
    px = small.load()
    for y in range(small.height):
        for x in range(small.width):
            # distance from a light just above the top, a little left of centre
            d = (((x - small.width * 0.4) / small.width) ** 2 + ((y + small.height * 0.1) / small.height) ** 2) ** 0.5
            t = min(1.0, d / 1.05)
            top, bottom = (118, 22, 17), (18, 11, 11)
            px[x, y] = tuple(round(a + (b - a) * t ** 0.9) for a, b in zip(top, bottom))
    return small.resize((W, H), Image.BICUBIC)


def spaced(draw: ImageDraw.ImageDraw, xy: tuple[float, float], text: str, f, fill, spacing: float, anchor="l") -> None:
    """Text with letter-spacing, like the banner's K A T E G N A  F C, centred vertically on y.
    anchor l, m or r for where x is."""
    widths = [draw.textlength(c, font=f) for c in text]
    total = sum(widths) + spacing * (len(text) - 1)
    x = xy[0] - {"l": 0, "m": total / 2, "r": total}[anchor]
    for c, w in zip(text, widths):
        draw.text((x, xy[1]), c, font=f, fill=fill, anchor="lm")
        x += w + spacing


def fit(draw: ImageDraw.ImageDraw, text: str, size: int, max_width: float, weight="Bold"):
    """The biggest font, from `size` down, that fits the width."""
    while size > 20 and draw.textlength(text, font=font(size, weight)) > max_width:
        size -= 2
    return font(size, weight)


def monogram(name: str, d: int) -> Image.Image:
    """A roundel with the other team's initials, in the crest's dark-and-red style."""
    words = [w for w in name.replace("FC", "").split() if w[0].isalnum()]
    letters = "".join(w[0] for w in words[:2]).upper() or name[:2].upper()
    im = Image.new("RGBA", (d * 4, d * 4))
    g = ImageDraw.Draw(im)
    g.ellipse((0, 0, d * 4 - 1, d * 4 - 1), fill=(214, 58, 46))
    g.ellipse((d * 0.2, d * 0.2, d * 3.8 - 1, d * 3.8 - 1), fill=(29, 22, 22))
    g.text((d * 2, d * 2), letters, font=font(int(d * 1.5)), fill=BONE, anchor="mm")
    return im.resize((d, d), Image.LANCZOS)


def render(data: dict, now: datetime, availability: dict | None) -> bytes | None:
    """The card as PNG bytes, or None when there's no next game to show."""
    us = data["team"]
    game = matchday.next_fixture(data, now)
    if not game:
        return None
    them = game["away"] if game["home"] == us else game["home"]
    kickoff = datetime.fromisoformat(game["kickoff"]).astimezone(matchday.UK)
    table = {r["team"]: r for r in data["table"]}

    im = background().convert("RGBA")
    layer = Image.new("RGBA", im.size)
    draw = ImageDraw.Draw(layer)
    cx = W / 2

    # heading
    spaced(draw, (cx, 88), "NEXT MATCH", font(30), PINK, 9, "m")
    spaced(draw, (cx, 132), f"{kickoff:%a} {kickoff.day} {kickoff:%b}  ·  {kickoff:%H:%M}  ·  EUSTON".upper(), font(26, "SemiBold"), MUTED, 4, "m")

    # the two sides, home on the left as the league lists them
    badge = 250
    crest = Image.open(ASSETS / "crest-dark.png").convert("RGBA").resize((badge, badge), Image.LANCZOS)
    sides = [(game["home"], 270), (game["away"], W - 270)]
    for name, x in sides:
        art = crest if name == us else monogram(name, badge - 20)
        layer.alpha_composite(art, (int(x - art.width / 2), int(195 + (badge - art.height) / 2)))
        f = fit(draw, name.upper(), 46, 400)
        draw.text((x, 478), name.upper(), font=f, fill=BONE, anchor="mm")
        row = table.get(name)
        if row:
            draw.text((x, 526), f"{matchday.ordinal(row['position'])}  ·  {row['points']} PTS", font=font(28, "SemiBold"), fill=PINK, anchor="mm")
    draw.text((cx, 320), "v", font=font(64, "Medium"), fill=MUTED, anchor="mm")

    # head to head numbers
    top = 590
    draw.rounded_rectangle((60, top, W - 60, top + 400), radius=28, fill=PANEL, outline=LINE, width=2)
    home, away = (table.get(n) for n, _ in sides)
    rows = [("FORM", None)]
    if home and away:
        per = lambda r, k: f"{r[k] / r['played']:.1f}" if r["played"] else "–"
        rows += [("SCORED A GAME", (per(home, "goals_for"), per(away, "goals_for"))),
                 ("CONCEDED A GAME", (per(home, "goals_against"), per(away, "goals_against"))),
                 ("GOAL DIFFERENCE", tuple(f"{r['goal_difference']:+d}".replace("-", "−") for r in (home, away)))]
    step = 400 / len(rows)
    for i, (label, values) in enumerate(rows):
        y = top + step * i + step / 2
        if i:
            draw.line((100, top + step * i, W - 100, top + step * i), fill=LINE, width=2)
        spaced(draw, (cx, y), label, font(22, "SemiBold"), MUTED, 4, "m")
        y -= 2
        if values is None:  # five little squares per side, oldest first
            for (name, x) in sides:
                form = matchday.results_of(data, name)[-5:]
                size, gap = 34, 10
                start = x - (len(form) * size + (len(form) - 1) * gap) / 2
                for j, r in enumerate(form):
                    x0 = start + j * (size + gap)
                    draw.rounded_rectangle((x0, y - size / 2, x0 + size, y + size / 2), radius=7, fill=RESULT[r])
                    draw.text((x0 + size / 2, y), r, font=font(20), fill=(255, 255, 255), anchor="mm")
        else:
            for (name, x), v in zip(sides, values):
                draw.text((x, y), v, font=font(44), fill=BONE, anchor="mm")

    # availability: a bar split in, maybe, out, not set
    top = 1030
    spaced(draw, (60, top + 12), "SQUAD", font(24), PINK, 6)
    if availability is None:
        draw.text((60, top + 44), "No lineup yet", font=font(34, "SemiBold"), fill=BONE)
    else:
        parts = [(availability[k], label, colour) for k, label, colour in STATUS]
        parts.append((len(availability["not_set"]), "TBC", NOT_SET))
        total = sum(n for n, _, _ in parts) or 1
        x, bar_w, y0 = 60.0, W - 120, top + 44
        draw.rounded_rectangle((60, y0, W - 60, y0 + 26), radius=13, fill=NOT_SET)
        segments = [(n, c) for n, _, c in parts if n]
        for k, (n, colour) in enumerate(segments):
            w = bar_w * n / total
            draw.rounded_rectangle((x, y0, x + w, y0 + 26), radius=13 if k in (0, len(segments) - 1) else 0, fill=colour)
            if 0 < k < len(segments) - 1:
                draw.rectangle((x, y0, x + w, y0 + 26), fill=colour)
            x += w
        lx = 60
        for n, label, colour in parts:
            draw.ellipse((lx, y0 + 52, lx + 18, y0 + 70), fill=colour)
            text = f"{n} {label}"
            draw.text((lx + 28, y0 + 61), text, font=font(30, "SemiBold"), fill=BONE, anchor="lm")
            lx += 28 + draw.textlength(text, font=font(30, "SemiBold")) + 44
        if availability["in"] < matchday.SIDE:
            draw.text((W - 60, top + 12), f"NEED {matchday.SIDE - availability['in']} MORE", font=font(24), fill=RED, anchor="rm")

    # what's at stake
    me, op = table.get(us), table.get(them)
    if me and op:
        y = 1230
        draw.line((60, y - 30, W - 60, y - 30), fill=LINE, width=2)
        outcomes = [("WIN", (1, 0)), ("DRAW", (0, 0)), ("LOSE", (0, 1))]
        for k, (label, score) in enumerate(outcomes):
            x = 60 + (W - 120) * (k + 0.5) / 3
            pos = matchday.position_after(data["table"], us, them, *score)
            arrow = "▲" if pos < me["position"] else "▼" if pos > me["position"] else "•"
            colour = RESULT["W"] if pos < me["position"] else RESULT["L"] if pos > me["position"] else MUTED
            spaced(draw, (x, y + 8), label, font(22, "SemiBold"), MUTED, 4, "m")
            draw.text((x, y + 52), f"{arrow} {matchday.ordinal(pos)}", font=font(40), fill=colour if arrow != "•" else BONE, anchor="mm")

    im.alpha_composite(layer)
    out = BytesIO()
    im.convert("RGB").save(out, "PNG", optimize=True)
    return out.getvalue()
