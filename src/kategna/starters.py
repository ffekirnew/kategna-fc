"""Starter tactics, added once to a new or existing database.

Each one is built around PlayFootball's rules for this league: the ball stays below head
height, no headers, the keeper rolls it out underarm and can't leave the area, one
back-pass to the keeper (rule 11), and the kick-off has to go backwards (rule 2).

Pitch coordinates are percentages: x left to right, y from their goal (0) to ours (100).
A frame lists the six players in the formation's order, keeper first.
"""


def _frame(positions, arrows=()):
    return {
        "positions": [{"x": x, "y": y} for x, y in positions],
        "arrows": [{"x1": a, "y1": b, "x2": c, "y2": d, "kind": k} for (a, b, c, d, k) in arrows],
    }


def _tactic(formation_id, labels, description, notes, attack, defence):
    return {
        "description": description,
        "formation_id": formation_id,
        "labels": labels,
        "notes": notes,
        "attack": {"frames": attack},
        "defence": {"frames": defence},
    }


def tactics(formation_ids: dict[str, int]) -> list[tuple[str, dict]]:
    f = formation_ids.get
    return [
        (
            "Build from the back",
            _tactic(
                f("2-2-1"),
                ["GK", "LB", "RB", "LM", "RM", "ST"],
                "The keeper has to roll it out underarm and can't leave the area, so we build short and "
                "on the floor. Once the keeper passes to you, someone else has to touch it before it goes "
                "back (rule 11), so the first pass forward has to be on.",
                [
                    "Roll it out quickly, underarm, to whichever full-back is free.",
                    "Start wide and deep. If there's space in front, carry it.",
                    "Stay back as cover while the left side goes forward.",
                    "Drop to show for the ball, then spin and run beyond.",
                    "Come inside for the lay-off and shoot early.",
                    "Back to goal: pin your defender, lay it off first time.",
                ],
                attack=[
                    _frame([(50, 91), (22, 74), (78, 74), (30, 50), (70, 50), (50, 24)],
                           [(50, 89, 24, 75, "pass"), (70, 50, 58, 46, "run")]),
                    _frame([(50, 91), (26, 64), (74, 76), (26, 54), (58, 46), (50, 28)],
                           [(26, 64, 49, 30, "pass"), (26, 54, 22, 30, "run"), (58, 46, 60, 36, "run")]),
                    _frame([(50, 91), (30, 60), (70, 74), (22, 30), (60, 36), (50, 28)],
                           [(50, 28, 59, 35, "pass"), (60, 36, 52, 4, "pass")]),
                ],
                defence=[_frame([(50, 91), (36, 74), (64, 74), (36, 58), (64, 58), (50, 40)])],
            ),
        ),
        (
            "High press",
            _tactic(
                f("1-2-2"),
                ["GK", "CB", "LM", "RM", "LF", "RF"],
                "Their keeper can't come out of the area, can't kick it long over head height, and can't "
                "get it straight back after passing out (rule 11). So when the keeper rolls it out, the "
                "receiver has nowhere to go: press them the moment it leaves the keeper's hand.",
                [
                    "Sweep behind the press, but stay inside the area.",
                    "Step up to halfway so the gaps stay small.",
                    "Tight on their wide player; step in front to intercept.",
                    "Tight on their wide player; step in front to intercept.",
                    "Curve your run so their keeper can't pass to your side.",
                    "Go at the receiver; your curve cuts off the pass back.",
                ],
                attack=[_frame([(50, 91), (50, 72), (26, 52), (74, 52), (36, 26), (64, 26)])],
                defence=[
                    _frame([(50, 91), (50, 62), (28, 40), (72, 40), (38, 22), (62, 22)],
                           [(62, 22, 55, 12, "run"), (38, 22, 34, 18, "run")]),
                    _frame([(50, 88), (54, 56), (44, 38), (76, 32), (48, 18), (72, 20)],
                           [(44, 38, 52, 30, "run"), (76, 32, 80, 24, "run")]),
                ],
            ),
        ),
        (
            "Mid block and counter",
            _tactic(
                f("2-2-1"),
                ["GK", "LB", "RB", "LM", "RM", "ST"],
                "Don't chase. Stay compact between the ball and our goal and shift across together, so "
                "they can only pass sideways. Win it in midfield, then break before they're set: one pass "
                "into the striker's feet, wingers sprint past.",
                [
                    "Organise from the back: shout the shift.",
                    "Shift to the ball with the midfield; no gaps between you.",
                    "Tuck in when the ball is on the other side.",
                    "Show them down the line, then win it.",
                    "Read the sideways pass and step in to intercept.",
                    "Stay central; you're the first pass on the break.",
                ],
                attack=[
                    _frame([(46, 90), (26, 70), (46, 74), (26, 54), (48, 56), (40, 44)],
                           [(48, 56, 41, 36, "pass"), (26, 54, 24, 28, "run"), (48, 56, 62, 40, "run")]),
                    _frame([(48, 90), (30, 66), (50, 72), (24, 28), (62, 40), (42, 34)],
                           [(42, 34, 25, 27, "pass"), (24, 28, 44, 6, "pass")]),
                ],
                defence=[
                    _frame([(50, 91), (38, 72), (62, 72), (38, 56), (62, 56), (50, 42)]),
                    _frame([(46, 90), (26, 70), (46, 74), (26, 54), (48, 56), (40, 44)],
                           [(38, 72, 27, 70, "run"), (62, 72, 47, 74, "run"), (62, 56, 49, 56, "run")]),
                ],
            ),
        ),
        (
            "Kick-off routine",
            _tactic(
                f("2-1-2"),
                ["GK", "LB", "RB", "CM", "LF", "RF"],
                "From kick-off the ball can't be played forwards (rule 2). Use it: go back to the left "
                "back, and both forwards run while their team is still setting itself. The long ball has "
                "to stay on the floor: anything over head height is a free kick to them.",
                [
                    "Stay home; you're the safety pass if it breaks down.",
                    "Take the back-pass and hit the diagonal along the ground.",
                    "Hold the middle in case they win it.",
                    "Kick off backwards to the left back, then move right.",
                    "Run in behind down the left the moment the ball goes back.",
                    "Drift into the middle for the cut-back.",
                ],
                attack=[
                    _frame([(50, 91), (30, 72), (70, 72), (50, 51), (38, 52), (62, 52)],
                           [(50, 51, 32, 70, "pass")]),
                    _frame([(50, 91), (32, 70), (70, 72), (60, 44), (30, 24), (56, 36)],
                           [(32, 70, 30, 28, "pass"), (38, 52, 30, 26, "run"), (62, 52, 56, 37, "run")]),
                    _frame([(50, 91), (34, 64), (68, 70), (60, 42), (30, 24), (54, 30)],
                           [(30, 24, 52, 30, "pass"), (54, 30, 50, 4, "pass")]),
                ],
                defence=[_frame([(50, 91), (34, 74), (66, 74), (50, 58), (38, 40), (62, 40)])],
            ),
        ),
        (
            "Protect a lead",
            _tactic(
                f("3-1-1"),
                ["GK", "LB", "CB", "RB", "CM", "ST"],
                "Last ten minutes and ahead: five behind the ball and keep it on the floor. Pass it around "
                "the back three, make them come and get it, and never hit a hopeful ball: over head height "
                "is a free kick to them.",
                [
                    "Stay big in the area; roll it to whoever is free.",
                    "Wide and calm; pass back to the centre if pressed.",
                    "The pivot of the back three: switch play when they press.",
                    "Wide and calm; pass back to the centre if pressed.",
                    "Always show for the ball between the three.",
                    "Hold it up, win fouls, use the clock.",
                ],
                attack=[
                    _frame([(50, 91), (20, 66), (50, 78), (80, 66), (50, 54), (50, 32)],
                           [(50, 78, 22, 67, "pass"), (20, 66, 48, 55, "pass"), (50, 54, 78, 65, "pass")]),
                ],
                defence=[_frame([(50, 91), (30, 74), (50, 76), (70, 74), (50, 60), (50, 44)])],
            ),
        ),
    ]


# The other team in each starter tactic, step by step, in the same coordinates. They attack
# downwards, towards our goal at the bottom; their keeper is at the top.
OPPONENTS = {
    "Build from the back": {
        "attack": [
            [(50, 9), (50, 30), (34, 50), (66, 50), (40, 64), (60, 64)],
            [(50, 9), (46, 32), (30, 48), (62, 50), (32, 60), (56, 66)],
            [(50, 9), (48, 26), (36, 36), (64, 40), (30, 52), (60, 58)],
        ],
        "defence": [[(50, 9), (50, 40), (30, 52), (70, 52), (42, 66), (58, 66)]],
    },
    "High press": {
        "attack": [[(50, 9), (40, 24), (60, 24), (36, 40), (64, 40), (50, 54)]],
        "defence": [
            [(50, 9), (30, 18), (70, 18), (34, 38), (66, 38), (50, 56)],
            [(50, 9), (74, 16), (30, 20), (38, 40), (70, 36), (50, 58)],
        ],
    },
    "Mid block and counter": {
        "attack": [
            [(50, 9), (40, 34), (66, 34), (28, 52), (58, 50), (44, 62)],
            [(50, 9), (36, 26), (56, 28), (34, 46), (60, 44), (48, 58)],
        ],
        "defence": [
            [(50, 9), (36, 30), (64, 30), (30, 48), (70, 48), (50, 60)],
            [(50, 9), (30, 32), (58, 30), (22, 48), (52, 46), (40, 60)],
        ],
    },
    "Kick-off routine": {
        "attack": [
            [(50, 9), (34, 26), (66, 26), (50, 34), (38, 46), (62, 46)],
            [(50, 9), (36, 24), (62, 24), (52, 32), (40, 40), (64, 42)],
            [(46, 10), (34, 20), (58, 22), (50, 30), (42, 40), (66, 40)],
        ],
        "defence": [[(50, 9), (34, 30), (66, 30), (50, 49), (40, 50), (60, 50)]],
    },
    "Protect a lead": {
        "attack": [[(50, 9), (36, 40), (64, 40), (28, 58), (72, 58), (50, 66)]],
        "defence": [[(50, 9), (40, 36), (60, 36), (28, 56), (72, 56), (50, 66)]],
    },
}


# Where the ball is in each step of the starter tactics: at the feet of whoever has it.
BALL = {
    "Build from the back": {"attack": [(50, 87), (26, 66), (50, 30)], "defence": [(50, 43)]},
    "High press": {"attack": [(50, 70)], "defence": [(50, 12), (74, 19)]},
    "Mid block and counter": {"attack": [(48, 58), (42, 36)], "defence": [(36, 33), (22, 51)]},
    "Kick-off routine": {"attack": [(50, 50), (32, 68), (30, 26)], "defence": [(50, 50)]},
    "Protect a lead": {"attack": [(50, 76)], "defence": [(40, 39)]},
}
