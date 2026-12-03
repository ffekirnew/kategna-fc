"""The bot's /next_match summary: the next league game, the squad's availability for it, both
teams' place and form, and what each result would do to the table.

Plain functions over the scraped league data (see league.py), so they're easy to test; the
server passes in what comes from the database (availability, our scorers). Output is Telegram
HTML: escape anything that comes from the league page or the squad.
"""

from datetime import datetime, timedelta
from html import escape
from zoneinfo import ZoneInfo

UK = ZoneInfo("Europe/London")
SIDE = 6  # 6-a-side: fewer than this many "in" and we can't field a team


def ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def next_fixture(data: dict, now: datetime) -> dict | None:
    """Our next game. Like the site, a game stays "next" until an hour after kick-off."""
    team = data["team"]
    return next((m for m in data["fixtures"] if team in (m["home"], m["away"])
                 and datetime.fromisoformat(m["kickoff"]) + timedelta(hours=1) > now), None)


def results_of(data: dict, team: str) -> list[str]:
    """W, D or L for each of a team's results, oldest first."""
    out = []
    for m in data["results"]:
        if team in (m["home"], m["away"]):
            mine, theirs = (m["home_goals"], m["away_goals"]) if m["home"] == team else (m["away_goals"], m["home_goals"])
            out.append("W" if mine > theirs else "D" if mine == theirs else "L")
    return out


def streak(form: list[str]) -> str | None:
    """"won their last 4", "lost the last 2", "unbeaten in 5", or nothing worth saying."""
    if not form:
        return None
    last, n = form[-1], 0
    while n < len(form) and form[-1 - n] == last:
        n += 1
    if last == "W" and n >= 2:
        return f"won the last {n}"
    if last == "L" and n >= 2:
        return f"lost the last {n}"
    unbeaten = 0
    while unbeaten < len(form) and form[-1 - unbeaten] != "L":
        unbeaten += 1
    return f"unbeaten in {unbeaten}" if unbeaten >= 3 else None


def ranked(table: list[dict]) -> list[dict]:
    # points, then goal difference, then goals scored: the usual order, and the page's own
    return sorted(table, key=lambda r: (-r["points"], -r["goal_difference"], -r["goals_for"]))


def position_after(table: list[dict], us: str, them: str, ours: int, theirs: int) -> int:
    """Where we'd be with this score against them, every other team as they are now."""
    rows = []
    for r in table:
        r = dict(r)
        for name, gf, ga in ((us, ours, theirs), (them, theirs, ours)):
            if r["team"] == name:
                r["played"] += 1
                r["goals_for"] += gf
                r["goals_against"] += ga
                r["goal_difference"] += gf - ga
                r["points"] += 3 if gf > ga else 1 if gf == ga else 0
        rows.append(r)
    return next(i for i, r in enumerate(ranked(rows), 1) if r["team"] == us)


def per_game_rank(table: list[dict], team: str, key: str, best_high: bool) -> tuple[float, int]:
    """A team's goals scored (or conceded) per game, and its rank in the league for it."""
    rate = lambda r: r[key] / r["played"] if r["played"] else 0.0
    order = sorted(table, key=rate, reverse=best_high)
    row = next(r for r in table if r["team"] == team)
    return rate(row), next(i for i, r in enumerate(order, 1) if r["team"] == team)


def form_line(form: list[str]) -> str:
    icons = {"W": "🟩", "D": "⬜", "L": "🟥"}
    return " ".join(icons[r] for r in form[-5:]) or "no games yet"


def summary(data: dict, now: datetime, availability: dict | None, scorers: list[tuple[str, int]]) -> str:
    """The /next_match message. `availability` is {"in", "maybe", "out": counts, "not_set": [names]}
    from the game's lineup, or None when there's no lineup for it yet; `scorers` is our top
    scorers this season as (name, goals), most first."""
    us = data["team"]
    game = next_fixture(data, now)
    if not game:
        return "No upcoming league game in the fixtures."
    them = game["away"] if game["home"] == us else game["home"]
    kickoff = datetime.fromisoformat(game["kickoff"]).astimezone(UK)
    table = {r["team"]: r for r in data["table"]}
    me, op = table.get(us), table.get(them)
    lines = [
        f"🏟️ <b>Next match · {kickoff:%a} {kickoff.day} {kickoff:%b}, {kickoff:%H:%M}</b>",
        f"<b>{escape(game['home'])}</b> v <b>{escape(game['away'])}</b> · Euston",
        "",
    ]

    # the squad
    if availability is None:
        lines.append("📋 No lineup for this game yet, so nobody's said if they can play.")
    else:
        a = availability
        lines.append(f"📋 <b>Squad:</b> {a['in']} in · {a['maybe']} maybe · {a['out']} out · {len(a['not_set'])} not set")
        if a["in"] < SIDE:
            short = SIDE - a["in"]
            lines.append(f"🚨 We need {short} more to make {SIDE}" + (f" ({a['maybe']} maybe)" if a["maybe"] else "") + ".")
        if a["not_set"]:
            lines.append("Still to answer: " + ", ".join(escape(n) for n in a["not_set"]))
    lines.append("")

    # the table and form
    if me and op:
        def standing(name: str, r: dict) -> str:
            gd = f"{r['goal_difference']:+d}".replace("-", "−")
            return f"{escape(name)}: {ordinal(r['position'])}, {r['points']} pts from {r['played']} (GD {gd})"
        lines.append("🏆 <b>Table</b>")
        lines.append(standing("Us", me))
        lines.append(standing(them, op))
        gap = op["points"] - me["points"]
        if gap > 0:
            lines.append(f"They're {gap} point{'s' * (gap != 1)} ahead of us.")
        elif gap < 0:
            lines.append(f"We're {-gap} point{'s' * (gap != -1)} ahead of them.")
        else:
            lines.append("We're level on points.")
        lines.append("")

    our_form, their_form = results_of(data, us), results_of(data, them)
    lines.append("🔥 <b>Form</b> (last 5, oldest first)")
    for label, form in (("Us", our_form), (escape(them), their_form)):
        s = streak(form)
        lines.append(f"{label}: {form_line(form)}" + (f" · {s}" if s else ""))
    if me and op:
        their_att, att_rank = per_game_rank(data["table"], them, "goals_for", True)
        their_def, def_rank = per_game_rank(data["table"], them, "goals_against", False)
        our_att, our_att_rank = per_game_rank(data["table"], us, "goals_for", True)
        our_def, our_def_rank = per_game_rank(data["table"], us, "goals_against", False)
        lines.append(f"They score {their_att:.1f} a game ({ordinal(att_rank)} best) and concede {their_def:.1f} ({ordinal(def_rank)} best).")
        lines.append(f"We score {our_att:.1f} a game ({ordinal(our_att_rank)} best) and concede {our_def:.1f} ({ordinal(our_def_rank)} best).")

    # earlier meetings this season
    met = [m for m in data["results"] if {m["home"], m["away"]} == {us, them}]
    if met:
        m = met[-1]
        lines.append(f"Last time: {escape(m['home'])} {m['home_goals']}–{m['away_goals']} {escape(m['away'])}.")
    else:
        lines.append("First meeting this season.")
    lines.append("")

    # what's at stake, other games that night as they stand
    if me and op:
        now_pos = me["position"]
        def move(pos: int) -> str:
            if pos < now_pos:
                return f"up to {ordinal(pos)}"
            if pos > now_pos:
                return f"down to {ordinal(pos)}"
            return f"stay {ordinal(pos)}"
        win, draw, lose = (position_after(data["table"], us, them, *score) for score in ((1, 0), (0, 0), (0, 1)))
        lines.append("⚖️ <b>What's at stake</b>")
        lines.append(f"Win: {move(win)} · Draw: {move(draw)} · Lose: {move(lose)}")
        if gap > 0 and gap <= 3:
            lines.append("A win " + ("takes us level with them on points." if gap == 3 else "takes us above them."))
        above = next((r for r in ranked(data["table"]) if r["position"] == now_pos - 1), None)
        if above and above["team"] != them:
            need = above["points"] - me["points"]
            lines.append(f"{escape(above['team'])} are {ordinal(above['position'])}, {need} point{'s' * (need != 1)} above us.")
        lines.append("(Before the night's other results.)")

    if scorers:
        lines.append("")
        lines.append("👟 <b>Our top scorers:</b> " + ", ".join(f"{escape(n)} {g}" for n, g in scorers[:3]))
    return "\n".join(lines).rstrip()
