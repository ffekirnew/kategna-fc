from kategna import league

# A trimmed copy of the Players' Lounge markup: the table, one result and one fixture,
# with the result repeated the way the page repeats it in several lists.
PAGE = """<html><head><title>Premier League - Season 3 2026 - Euston Thursday 6's | Euston Players Lounge</title></head><body>
<table id="standings" class="table"><thead><tr><th></th><th>Name</th><th>P</th><th>W</th><th>D</th><th>L</th>
<th>GF</th><th>GA</th><th>GD</th><th>PTS</th></tr></thead><tbody>
<tr><th>1 </th><td>The Vic FC </td><td>6 </td><td>4 </td><td>1 </td><td>1 </td><td>27 </td><td>15 </td><td>12 </td><td>13 </td></tr>
<tr><th>2 </th><td>Kategna </td><td>7 </td><td>3 </td><td>0 </td><td>4 </td><td>33 </td><td>37 </td><td>-4 </td><td>9 </td></tr>
</tbody></table>
%s
<div><p class="small">03/12/2026 18:45</p><p>Split the xG</p><p></p><p>vs</p><p></p><p>Kategna</p></div>
</body></html>"""
RESULT = '<div><p class="small">26/11/2026 20:15</p><p>Kategna</p><p>4</p><p>vs</p><p>9</p><p>The Vic FC</p></div>'


def test_parse_reads_table_results_and_fixtures():
    data = league.parse(PAGE % (RESULT * 2), "kategna")
    assert data["name"] == "Premier League - Season 3 2026 - Euston Thursday 6's"
    assert data["team"] == "Kategna"
    assert data["table"][1] == {
        "position": 2, "team": "Kategna", "played": 7, "won": 3, "drawn": 0, "lost": 4,
        "goals_for": 33, "goals_against": 37, "goal_difference": -4, "points": 9,
    }
    assert data["results"] == [{
        "kickoff": "2026-11-26T20:15:00+00:00", "home": "Kategna", "away": "The Vic FC", "home_goals": 4, "away_goals": 9,
    }]
    assert data["fixtures"][0]["home"] == "Split the xG"
    assert data["fixtures"][0]["home_goals"] is None


def test_parse_refuses_a_page_without_the_team():
    import pytest

    with pytest.raises(league.LeagueError):
        league.parse(PAGE % RESULT, "Someone Else FC")


def test_league_endpoint_keeps_the_last_good_copy(client, monkeypatch):
    from kategna import server
    from tests.test_api import setup_coach

    setup_coach(client)
    monkeypatch.setattr(server, "LEAGUE_URL", "https://example.invalid/league")
    monkeypatch.setattr(league, "fetch", lambda url, team: league.parse(PAGE % RESULT, team))
    assert client.post("/api/league/refresh").json()["data"]["team"] == "Kategna"

    def broken(url, team):
        raise league.LeagueError("page changed")

    monkeypatch.setattr(league, "fetch", broken)
    info = client.post("/api/league/refresh").json()
    assert info["error"] == "LeagueError: page changed"
    assert info["data"]["table"][1]["points"] == 9
