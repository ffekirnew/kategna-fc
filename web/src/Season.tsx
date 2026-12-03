import { CalendarPlus, ChevronRight, Minus, Plus } from "lucide-react";
import { useState } from "react";
import {
  Formation, LeagueInfo, Lineup, LineupData, Tactic, User, api, callName, kitName, longDate,
} from "./api";
import { Game } from "./Matchday";
import { Pitch } from "./Pitch";
import { appeared } from "./Squad";
import { ConfirmButton, Empty, PageHead } from "./ui";

const UK_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });
const UK_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
// a game counts as played two hours after kick-off
const PLAYED_AFTER = 2 * 3600000;

type Outcome = "W" | "D" | "L";
interface SeasonGame {
  date: string;              // YYYY-MM-DD, which is also the name of its lineup
  kickoff: string | null;    // ISO time, when the league has it
  opponent: string | null;   // null for a game that isn't in the league schedule
  home: boolean;
  us: number | null;
  them: number | null;
  played: boolean;
  lineup?: Lineup;
}

// Every game this season: the league's fixtures and results for our team, plus any game
// planned in the app that isn't in the schedule (a friendly, say).
function seasonGames(league: LeagueInfo | null, lineups: Lineup[]): SeasonGame[] {
  const data = league?.data;
  const games: SeasonGame[] = [];
  if (data) {
    for (const m of [...data.results, ...data.fixtures]) {
      if (m.home !== data.team && m.away !== data.team) continue;
      const home = m.home === data.team;
      const scored = m.home_goals !== null;
      games.push({
        date: m.kickoff.slice(0, 10), kickoff: m.kickoff, opponent: home ? m.away : m.home, home,
        us: scored ? (home ? m.home_goals : m.away_goals) : null, them: scored ? (home ? m.away_goals : m.home_goals) : null,
        played: scored || Date.now() > new Date(m.kickoff).getTime() + PLAYED_AFTER,
      });
    }
  }
  for (const l of lineups) {
    if (!games.some((g) => g.date === l.name)) {
      games.push({ date: l.name, kickoff: null, opponent: null, home: true, us: null, them: null,
        played: new Date(`${l.name}T23:59:59`).getTime() < Date.now() });
    }
  }
  for (const g of games) g.lineup = lineups.find((l) => l.name === g.date);
  return games.sort((a, b) => a.date.localeCompare(b.date));
}

const outcome = (g: SeasonGame): Outcome | null =>
  g.us === null || g.them === null ? null : g.us > g.them ? "W" : g.us < g.them ? "L" : "D";
const suffix = (n: number) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
};
const recorded = (l?: Lineup) => Object.values(l?.data.goals ?? {}).reduce((a, b) => a + b, 0);

export function Season({ league, lineups, formations, tactics, users, isCoach, openDate, onOpenDate, onOpenTactic, onChanged, onError }: {
  league: LeagueInfo | null;
  lineups: Lineup[];
  formations: Formation[];
  tactics: Tactic[];
  users: User[];
  isCoach: boolean;
  openDate: string | null;
  onOpenDate: (date: string | null) => void;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const games = seasonGames(league, lineups);
  const open = games.find((g) => g.date === openDate);
  if (open) {
    return (
      <GamePage game={open} formations={formations} tactics={tactics} users={users} league={league} isCoach={isCoach}
        onBack={() => onOpenDate(null)} onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />
    );
  }

  const data = league?.data;
  const me = data?.table.find((r) => r.team === data.team);
  const next = games.find((g) => !g.played);
  const upcoming = games.filter((g) => !g.played && g !== next);
  const played = games.filter((g) => g.played).reverse();

  // Season totals from the games this season.
  const totals = (key: "goals" | "assists") => {
    const sum = new Map<number, number>();
    for (const g of games) for (const [id, n] of Object.entries(g.lineup?.data[key] ?? {})) sum.set(Number(id), (sum.get(Number(id)) ?? 0) + n);
    return [...sum.entries()].map(([id, n]) => ({ user: users.find((u) => u.id === id), n }))
      .filter((x): x is { user: User; n: number } => !!x.user).sort((a, b) => b.n - a.n || a.user.name.localeCompare(b.user.name)).slice(0, 5);
  };
  const scorers = totals("goals"), assisters = totals("assists");

  const row = (g: SeasonGame) => {
    const o = outcome(g);
    const goals = recorded(g.lineup);
    return (
      <li key={g.date}>
        <button className="fixture-row" onClick={() => onOpenDate(g.date)}>
          <span className="fx-date">{g.kickoff ? UK_DAY.format(new Date(g.kickoff)) : longDate(g.date)}</span>
          <span className="fx-opp">{g.opponent ? `${g.home ? "v" : "at"} ${g.opponent}` : "Other game"}</span>
          {o ? <span className={`fx-score r-${o}`}>{g.us}–{g.them}</span> : g.played ? <span className="muted small">—</span> : g.kickoff ? <span className="fx-time">{UK_TIME.format(new Date(g.kickoff))}</span> : null}
          {goals > 0 && <span className="fx-goals" title={`${goals} goals recorded`}>⚽ {goals}</span>}
          <ChevronRight size={16} className="fx-go" />
        </button>
      </li>
    );
  };

  return (
    <div className="page season">
      <PageHead title="Season" subtitle={data ? data.name.split(" - ").join(" · ") : "This season's games."} />

      {me && (
        <section className="season-summary">
          <div className="ss-stat"><strong>{me.position}<sup>{suffix(me.position)}</sup></strong><span>position</span></div>
          <div className="ss-stat"><strong>{me.points}</strong><span>points</span></div>
          <div className="ss-stat"><strong>{me.won}-{me.drawn}-{me.lost}</strong><span>W-D-L</span></div>
          <div className="ss-stat"><strong>{me.goals_for}:{me.goals_against}</strong><span>goals</span></div>
        </section>
      )}

      {(scorers.length > 0 || assisters.length > 0) && (
        <section className="leaders">
          {[["Top scorers", scorers], ["Top assists", assisters]].map(([title, list]) => (
            <div key={title as string} className="leader-card">
              <h3>{title as string}</h3>
              <ol>
                {(list as { user: User; n: number }[]).map(({ user, n }) => (
                  <li key={user.id}><span>{kitName(user)}</span><strong>{n}</strong></li>
                ))}
                {(list as unknown[]).length === 0 && <li className="muted">None recorded yet</li>}
              </ol>
            </div>
          ))}
        </section>
      )}

      {next && (
        <button className="next-game" onClick={() => onOpenDate(next.date)}>
          <span className="eyebrow-dark">Next game</span>
          <strong>{next.opponent ? `${next.home ? "v" : "at"} ${next.opponent}` : "Other game"}</strong>
          <span>{next.kickoff ? `${UK_DAY.format(new Date(next.kickoff))} · ${UK_TIME.format(new Date(next.kickoff))} kick-off` : longDate(next.date)}</span>
          <span className="next-cta">{next.lineup ? "Open the plan" : isCoach ? "Plan this game" : "Not planned yet"}<ChevronRight size={16} /></span>
        </button>
      )}

      {upcoming.length > 0 && (
        <section className="fixture-group"><h3>Coming up</h3><ul className="fixture-list">{upcoming.map(row)}</ul></section>
      )}
      {played.length > 0 && (
        <section className="fixture-group"><h3>Played</h3><ul className="fixture-list">{played.map(row)}</ul></section>
      )}
      {games.length === 0 && <Empty>The season's fixtures haven't loaded yet.</Empty>}
    </div>
  );
}

// The Matchday tab: straight into the next game's planner.
export function Matchday({ league, lineups, formations, tactics, users, isCoach, onOpenTactic, onChanged, onError }: {
  league: LeagueInfo | null;
  lineups: Lineup[];
  formations: Formation[];
  tactics: Tactic[];
  users: User[];
  isCoach: boolean;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const next = seasonGames(league, lineups).find((g) => !g.played);
  if (!next) {
    return (
      <div className="page">
        <PageHead title="Matchday" />
        <Empty>{league?.data ? "No more games this season." : "The fixtures haven't loaded yet."}</Empty>
      </div>
    );
  }
  return <GamePage game={next} formations={formations} tactics={tactics} users={users} league={league} isCoach={isCoach}
    onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />;
}

// One game: the planner if it's still to come, the result and who scored if it's been played.
function GamePage({ game, formations, tactics, users, league, isCoach, onBack, onOpenTactic, onChanged, onError }: {
  game: SeasonGame;
  formations: Formation[];
  tactics: Tactic[];
  users: User[];
  league: LeagueInfo | null;
  isCoach: boolean;
  // without it the page is the Matchday tab: titled "Matchday", with no back link
  onBack?: () => void;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const title = game.opponent ? `${game.home ? "v" : "at"} ${game.opponent}` : longDate(game.date);
  const create = () => {
    const f = formations.find((x) => x.name === "2-2-1") ?? formations[0];
    const data: LineupData = { formation_id: f.id, tactic_ids: [], starters: Array(6).fill(null), bench: [], notes: "", availability: {}, goals: {}, assists: {} };
    api.create("lineup", game.date, data).then(onChanged).catch(onError);
  };

  if (!game.played) {
    return (
      <div className="page matchday-page">
        {onBack
          ? <PageHead back={{ label: "Season", onClick: onBack }} title={title} />
          : <PageHead title="Matchday" subtitle={`The next game: ${title}${game.kickoff ? `, ${UK_DAY.format(new Date(game.kickoff))}` : ""}.`} />}
        {game.lineup ? (
          <Game key={game.lineup.id} lineup={game.lineup} formations={formations} tactics={tactics} users={users} league={league}
            isCoach={isCoach} onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />
        ) : isCoach ? (
          <div className="empty">
            <p>Nobody has planned this game yet.</p>
            <button className="btn primary" onClick={create}><CalendarPlus size={16} />Plan this game</button>
          </div>
        ) : (
          <Empty>Your coach hasn't planned this game yet.</Empty>
        )}
      </div>
    );
  }
  return <PlayedGame game={game} title={title} formations={formations} tactics={tactics} users={users} isCoach={isCoach}
    onBack={onBack} onCreate={create} onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />;
}

function PlayedGame({ game, title, formations, tactics, users, isCoach, onBack, onCreate, onOpenTactic, onChanged, onError }: {
  game: SeasonGame; title: string; formations: Formation[]; tactics: Tactic[]; users: User[]; isCoach: boolean;
  onBack?: () => void; onCreate: () => void; onOpenTactic: (id: number) => void; onChanged: () => void; onError: (e: unknown) => void;
}) {
  const lineup = game.lineup;
  const [goals, setGoals] = useState<Record<string, number>>(lineup?.data.goals ?? {});
  const [assists, setAssists] = useState<Record<string, number>>(lineup?.data.assists ?? {});
  const [played, setPlayed] = useState<Set<number>>(lineup ? appeared(lineup) : new Set());
  const [dirty, setDirty] = useState(false);
  const o = outcome(game);
  const ours = Object.values(goals).reduce((a, b) => a + b, 0);
  const byId = (id: number | null) => users.find((u) => u.id === id);

  const bump = (which: "goals" | "assists", u: User, by: number) => {
    const [map, set] = which === "goals" ? [goals, setGoals] : [assists, setAssists];
    const n = Math.max(0, Math.min(30, (map[String(u.id)] ?? 0) + by));
    set({ ...map, [String(u.id)]: n });
    setDirty(true);
  };
  const save = () => {
    if (!lineup) return;
    api.update("lineup", lineup.id, lineup.name, { ...lineup.data, availability_base: lineup.data.availability, goals, assists, played: [...played] }).then(() => { setDirty(false); onChanged(); }).catch(onError);
  };

  const formation = lineup && (formations.find((f) => f.id === lineup.data.formation_id) ?? formations[0]);
  const hasLineup = !!lineup && lineup.data.starters.some((s) => s !== null);
  // who played first, then everyone else
  const inSquad = played;
  const togglePlayed = (u: User) => {
    const next = new Set(played);
    if (next.has(u.id)) next.delete(u.id);
    else next.add(u.id);
    setPlayed(next);
    setDirty(true);
  };
  const byNumber = [...users].sort((a, b) => (a.number ?? 100) - (b.number ?? 100) || a.name.localeCompare(b.name));
  const people = [...users].sort((a, b) =>
    ((goals[String(b.id)] ?? 0) + (assists[String(b.id)] ?? 0)) - ((goals[String(a.id)] ?? 0) + (assists[String(a.id)] ?? 0))
    || Number(inSquad.has(b.id)) - Number(inSquad.has(a.id)) || (a.number ?? 100) - (b.number ?? 100));
  const plan = (lineup?.data.tactic_ids ?? []).map((id) => tactics.find((t) => t.id === id)).filter((t): t is Tactic => !!t);

  return (
    <div className="page matchday-page">
      <PageHead back={onBack && { label: "Season", onClick: onBack }} title={title}
        action={isCoach && lineup && <button className="btn primary" disabled={!dirty} onClick={save}>{dirty ? "Save" : "Saved"}</button>} />
      <div className="game">
        <section className="game-banner">
          <div>
            <span className="eyebrow-dark">{game.kickoff ? UK_DAY.format(new Date(game.kickoff)) : longDate(game.date)}</span>
            <strong>{o ? `${o === "W" ? "Won" : o === "L" ? "Lost" : "Drew"} ${game.us}–${game.them}` : "Played"}</strong>
            {game.opponent && <span className="muted">{game.home ? "Home" : "Away"} · {game.opponent}</span>}
          </div>
        </section>

        {lineup && (
          <section className="game-card">
            <header>
              <h3>Who played</h3>
              <span className="muted">{played.size} {played.size === 1 ? "player" : "players"}</span>
            </header>
            {isCoach ? (
              <>
                <div className="chips">
                  {byNumber.map((u) => (
                    <button key={u.id} className={`chip ${played.has(u.id) ? "on" : ""}`} aria-pressed={played.has(u.id)} onClick={() => togglePlayed(u)}>
                      {kitName(u)}
                    </button>
                  ))}
                </div>
                <p className="hint left">Tap everyone who played, starting or off the bench. They count as an appearance.</p>
              </>
            ) : played.size ? (
              <p className="prose">{byNumber.filter((u) => played.has(u.id)).map(kitName).join(", ")}</p>
            ) : (
              <p className="muted">Not recorded.</p>
            )}
          </section>
        )}

        <section className="game-card">
          <header>
            <h3>Goals and assists</h3>
            {game.us !== null && <span className={`muted ${ours > game.us ? "a-out" : ""}`}>{ours} of {game.us} goals recorded</span>}
          </header>
          {!lineup ? (
            isCoach
              ? <div className="row"><button className="btn primary" onClick={onCreate}><Plus size={16} />Record this game</button></div>
              : <p className="muted">No scorers recorded for this game.</p>
          ) : isCoach ? (
            <ul className="tally">
              {people.map((u) => (
                <li key={u.id} className={inSquad.has(u.id) ? "" : "dim"}>
                  <span className="tally-who">{kitName(u)}</span>
                  {(["goals", "assists"] as const).map((k) => {
                    const n = (k === "goals" ? goals : assists)[String(u.id)] ?? 0;
                    return (
                      <span key={k} className={`stepper ${n ? "on" : ""}`} aria-label={`${u.name}'s ${k}`}>
                        <button onClick={() => bump(k, u, -1)} disabled={!n} aria-label={`One less ${k === "goals" ? "goal" : "assist"}`}><Minus size={14} /></button>
                        <span><b>{n}</b>{k === "goals" ? "G" : "A"}</span>
                        <button onClick={() => bump(k, u, 1)} aria-label={`One more ${k === "goals" ? "goal" : "assist"}`}><Plus size={14} /></button>
                      </span>
                    );
                  })}
                </li>
              ))}
            </ul>
          ) : (
            <ul className="tally read">
              {people.filter((u) => goals[String(u.id)] || assists[String(u.id)]).map((u) => (
                <li key={u.id}>
                  <span className="tally-who">{kitName(u)}</span>
                  {goals[String(u.id)] ? <span className="pill-g">⚽ {goals[String(u.id)]}</span> : null}
                  {assists[String(u.id)] ? <span className="pill-a">{assists[String(u.id)]} assist{assists[String(u.id)] > 1 ? "s" : ""}</span> : null}
                </li>
              ))}
              {ours === 0 && Object.keys(assists).length === 0 && <li className="muted">No scorers recorded yet.</li>}
            </ul>
          )}
        </section>

        <section className="game-card">
          <header><h3>Lineup</h3></header>
          {hasLineup && formation ? (
            <div className="lineup-pitch">
              <Pitch tokens={formation.data.slots.map((s, i) => {
                const u = byId(lineup!.data.starters[i]);
                return { ...s, label: u?.number ? String(u.number) : s.label, keeper: i === 0, name: u ? `${callName(u)}${u.captain ? " (C)" : ""}` : "—", empty: !u };
              })} />
            </div>
          ) : (
            <p className="muted">Lineup unavailable: it wasn't recorded for this game.</p>
          )}
        </section>

        {plan.length > 0 && (
          <section className="game-card">
            <header><h3>Tactics used</h3></header>
            <ol className="plan">
              {plan.map((t, i) => (
                <li key={t.id} className="plan-item">
                  <span className="plan-letter">{String.fromCharCode(65 + i)}</span>
                  <button className="btn tactic-link" onClick={() => onOpenTactic(t.id)}><strong>{t.name}</strong><ChevronRight size={16} /></button>
                </li>
              ))}
            </ol>
          </section>
        )}

        {isCoach && lineup && (
          <div className="danger-zone">
            <ConfirmButton label="Delete this game's record" confirm="Tap again to delete" onConfirm={() => api.remove("lineup", lineup.id).then(onChanged).catch(onError)} />
          </div>
        )}
      </div>
    </div>
  );
}
