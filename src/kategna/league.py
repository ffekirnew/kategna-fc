"""The team's league, read from PlayFootball's Players' Lounge page.

The page lists the table (`table#standings`) and every match as a run of paragraphs:
a date and time, the home team, home goals, "vs", away goals, the away team. Fixtures not
yet played have empty scores. Times are UK local time.
"""

import re
import urllib.request
from datetime import datetime
from html.parser import HTMLParser
from zoneinfo import ZoneInfo

UK = ZoneInfo("Europe/London")
DATE = re.compile(r"^\d{2}/\d{2}/\d{4} \d{2}:\d{2}$")
# PlayFootball turns away requests that don't look like a browser.
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
COLUMNS = ["played", "won", "drawn", "lost", "goals_for", "goals_against", "goal_difference", "points"]


class LeagueError(Exception):
    pass


class _Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title = ""
        self.paragraphs: list[str] = []
        self.rows: list[list[str]] = []
        self._in = {"title": False, "p": False, "standings": False, "cell": False}
        self._text: list[str] = []
        self._row: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self._in["title"] = True
        elif tag == "p":
            self._in["p"], self._text = True, []
        elif tag == "table" and dict(attrs).get("id") == "standings":
            self._in["standings"] = True
        elif tag == "tr" and self._in["standings"]:
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._in["cell"], self._text = True, []

    def handle_endtag(self, tag):
        if tag == "title":
            self._in["title"] = False
        elif tag == "p" and self._in["p"]:
            self._in["p"] = False
            self.paragraphs.append(" ".join("".join(self._text).split()))
        elif tag in ("td", "th") and self._in["cell"]:
            self._in["cell"] = False
            self._row.append(" ".join("".join(self._text).split()))
        elif tag == "tr" and self._row is not None:
            if self._row:
                self.rows.append(self._row)
            self._row = None
        elif tag == "table" and self._in["standings"]:
            self._in["standings"] = False

    def handle_data(self, data):
        if self._in["title"]:
            self.title += data
        if self._in["p"] or self._in["cell"]:
            self._text.append(data)


def _goals(s: str) -> int | None:
    return int(s) if s.isdigit() else None


def parse(html: str, team: str) -> dict:
    page = _Page()
    page.feed(html)

    table = []
    for row in page.rows:
        if len(row) == 10 and row[0].isdigit():
            entry = {"position": int(row[0]), "team": row[1]}
            entry.update({col: int(v) for col, v in zip(COLUMNS, row[2:])})
            table.append(entry)
    if not any(r["team"].casefold() == team.casefold() for r in table):
        raise LeagueError(f"{team} isn't in the league table on the page")

    # The page shows the same match in several lists (recent, all, by team): keep one of each.
    matches: dict[tuple, dict] = {}
    p = page.paragraphs
    for i, text in enumerate(p[:-5]):
        if DATE.match(text) and p[i + 3] == "vs":
            kickoff = datetime.strptime(text, "%d/%m/%Y %H:%M").replace(tzinfo=UK)
            home, away = p[i + 1], p[i + 5]
            matches[(kickoff, home, away)] = {
                "kickoff": kickoff.isoformat(),
                "home": home,
                "away": away,
                "home_goals": _goals(p[i + 2]),
                "away_goals": _goals(p[i + 4]),
            }
    ordered = [matches[k] for k in sorted(matches, key=lambda k: k[0])]
    if not ordered:
        raise LeagueError("no fixtures or results on the page")

    return {
        "name": page.title.split("|")[0].strip(),
        "team": next(r["team"] for r in table if r["team"].casefold() == team.casefold()),
        "table": table,
        "results": [m for m in ordered if m["home_goals"] is not None],
        "fixtures": [m for m in ordered if m["home_goals"] is None],
    }


def fetch(url: str, team: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "en-GB,en;q=0.9"})
    with urllib.request.urlopen(req, timeout=30) as res:
        return parse(res.read().decode("utf-8", errors="replace"), team)
