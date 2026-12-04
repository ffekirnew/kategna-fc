from datetime import UTC, datetime

from kategna import matchday


def row(pos, team, played, won, drawn, lost, gf, ga):
    return {"position": pos, "team": team, "played": played, "won": won, "drawn": drawn, "lost": lost,
            "goals_for": gf, "goals_against": ga, "goal_difference": gf - ga, "points": won * 3 + drawn}


def match(day, home, away, hg=None, ag=None, time="18:45"):
    return {"kickoff": f"2026-{day}T{time}:00+00:00", "home": home, "away": away, "home_goals": hg, "away_goals": ag}


LEAGUE = {
    "team": "Kategna",
    "table": [
        row(1, "Rovers", 3, 3, 0, 0, 12, 3),
        row(2, "United", 3, 2, 0, 1, 9, 6),
        row(3, "Kategna", 3, 1, 1, 1, 8, 8),
        row(4, "Athletic", 3, 0, 1, 2, 3, 15),
    ],
    "results": [
        match("11-05", "Kategna", "Rovers", 1, 4),
        match("11-05", "United", "Athletic", 5, 0),
        match("11-12", "Athletic", "Kategna", 2, 2),
        match("11-12", "Rovers", "United", 3, 1),
        match("11-19", "Kategna", "Athletic", 5, 2),
        match("11-19", "United", "Rovers", 3, 5),
    ],
    "fixtures": [
        match("12-03", "United", "Kategna", time="19:30"),
        match("12-10", "Rovers", "Kategna"),
    ],
}
BEFORE = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)


def test_form_and_streaks():
    assert matchday.results_of(LEAGUE, "Kategna") == ["L", "D", "W"]
    assert matchday.results_of(LEAGUE, "Rovers") == ["W", "W", "W"]
    assert matchday.streak(["W", "W", "W"]) == "won the last 3"
    assert matchday.streak(["W", "L", "L"]) == "lost the last 2"
    assert matchday.streak(["L", "W", "D", "W"]) == "unbeaten in 3"
    assert matchday.streak(["L", "D", "W"]) is None
    assert [matchday.ordinal(n) for n in (1, 2, 3, 4, 11, 12, 13, 21, 22)] == \
        ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]


def test_next_fixture_stays_until_an_hour_after_kick_off():
    assert matchday.next_fixture(LEAGUE, BEFORE)["away"] == "Kategna"
    during = datetime(2026, 12, 3, 20, 15, tzinfo=UTC)  # 45 minutes after kick-off
    assert matchday.next_fixture(LEAGUE, during)["home"] == "United"
    after = datetime(2026, 12, 3, 21, 0, tzinfo=UTC)
    assert matchday.next_fixture(LEAGUE, after)["home"] == "Rovers"
    assert matchday.next_fixture(LEAGUE, datetime(2027, 1, 1, tzinfo=UTC)) is None


def test_what_each_result_does_to_the_table():
    table = LEAGUE["table"]
    # United have 6, we have 4: a win puts us above them on points
    assert matchday.position_after(table, "Kategna", "United", 1, 0) == 2
    assert matchday.position_after(table, "Kategna", "United", 0, 0) == 3
    assert matchday.position_after(table, "Kategna", "United", 0, 1) == 3


def test_summary():
    availability = {"in": 4, "maybe": 1, "out": 2, "not_set": ["@SegniH"]}
    text = matchday.summary(LEAGUE, BEFORE, availability, [("Feysel", 7), ("Abel", 3)])
    assert "Next match · Thu 3 Dec, 19:30" in text
    assert "<b>United</b> v <b>Kategna</b>" in text
    assert "4 in · 1 maybe · 2 out · 1 not set" in text
    assert "We need 2 more to make 6 (1 maybe)" in text
    assert "Still to answer: @SegniH" in text
    assert "Us: 3rd, 4 pts from 3 (GD +0)" in text
    assert "They're 2 points ahead of us." in text
    assert "Us: 🟥 ⬜ 🟩" in text
    assert "Last time: United" not in text and "First meeting this season." in text
    assert "Win: up to 2nd · Draw: stay 3rd · Lose: stay 3rd" in text
    assert "A win takes us above them." in text
    assert "Our top scorers:</b> Feysel 7, Abel 3" in text


def test_summary_without_a_lineup_or_a_game():
    text = matchday.summary(LEAGUE, BEFORE, None, [])
    assert "No lineup for this game yet" in text and "top scorers" not in text
    assert matchday.summary(LEAGUE, datetime(2027, 1, 1, tzinfo=UTC), None, []) == "No upcoming league game in the fixtures."


def test_names_from_the_league_page_are_escaped():
    league = {**LEAGUE, "fixtures": [match("12-03", "<b>Bad</b> & Co", "Kategna")], "table": LEAGUE["table"]}
    text = matchday.summary(league, BEFORE, None, [])
    assert "&lt;b&gt;Bad&lt;/b&gt; &amp; Co" in text and "<b>Bad</b>" not in text


def test_card_draws_a_png():
    from io import BytesIO
    from PIL import Image
    from kategna import card

    png = card.render(LEAGUE, BEFORE, {"in": 4, "maybe": 1, "out": 2, "not_set": ["@SegniH"]})
    im = Image.open(BytesIO(png))
    assert im.format == "PNG" and im.size == (card.W, card.H)
    assert card.render(LEAGUE, BEFORE, None) is not None
    assert card.render(LEAGUE, datetime(2027, 1, 1, tzinfo=UTC), None) is None
    assert card.monogram("GLOBAL RUN FC", 100).size == (100, 100)


def test_story_sentences():
    assert matchday.run_sentence(["L", "W", "W"], True) == "We've won our last 2."
    assert matchday.run_sentence(["W", "L", "L", "L"], False) == "They've lost their last 3."
    assert matchday.run_sentence(["L", "W", "D", "W"], True) == "We're unbeaten in 3."
    assert matchday.run_sentence(["W", "L", "D", "L"], False) == "They haven't won in 3."
    assert matchday.run_sentence(["L", "D", "W"], True) is None
    assert matchday.last_result(LEAGUE, "Kategna", True) == "Last time out we beat Athletic 5–2."
    assert matchday.last_result(LEAGUE, "United", False) == "Last time out they lost 3–5 to Rovers."
    assert matchday.extremes(LEAGUE["table"], "Athletic", False) == [
        "They score the fewest in the league (1.0 a game).", "They concede the most in the league (5.0 a game)."]
    assert matchday.extremes(LEAGUE["table"], "Kategna", True) == []


def test_caption_tells_what_the_card_does_not():
    availability = {"in": 4, "maybe": 1, "out": 1, "not_set": ["@SegniH"], "maybe_names": ["Abel"], "out_names": ["Nazrawi"]}
    text = matchday.caption(LEAGUE, BEFORE, availability, [("Feysel", 7)])
    assert text.startswith("🏟️ <b>United v Kategna</b> · Thu 3 Dec, 19:30")
    assert "Still to answer:</b> @SegniH" in text and "Reply /available, /maybe or /out." in text
    assert "Maybe:</b> Abel" in text and "Out:</b> Nazrawi" in text
    assert "• Last time out we beat Athletic 5–2." in text
    assert "• They've lost their last 1." not in text and "Last time out they lost 3–5 to Rovers." in text
    assert "We haven't played them this season." in text
    assert "Top scorers:</b> Feysel 7" in text
    for on_the_card in ("pts", "Win:", "🟩", "a game (", "in ·"):
        assert on_the_card not in text.replace("(1.0 a game)", "")
    assert "No lineup yet" in matchday.caption(LEAGUE, BEFORE, None, [])
