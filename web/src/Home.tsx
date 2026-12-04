import { ArrowRight, CalendarPlus, MapPin, RefreshCw } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { Formation, LeagueInfo, LeagueMatch, LeagueRow, Lineup, User, api, callName, kitName } from "./api";
import { Pitch } from "./Pitch";
import { InstallCard } from "./install";
import { VENUE_MAP } from "./rules";

export const UK_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });
export const UK_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// One line about what the next game means for the table.
function stakes(opponent: string, them: LeagueRow, me: LeagueRow): string {
  const gap = them.points - me.points;
  if (gap > 3) return `${opponent} are ${plural(gap, "point")} ahead of us. A win cuts that to ${gap - 3}.`;
  if (gap === 3) return `${opponent} are 3 points ahead. Beat them and we're level.`;
  if (gap > 0 || (gap === 0 && them.position < me.position)) return `Beat ${opponent} and we go above them.`;
  if (gap === 0) return `${opponent} are level with us on points. A win puts daylight between us.`;
  return `${opponent} are ${ordinal(them.position)}, ${plural(-gap, "point")} behind us. Keep them there.`;
}
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export type Outcome = "W" | "D" | "L";
export function outcome(m: LeagueMatch, team: string): { result: Outcome; us: number; them: number; opponent: string; home: boolean } {
  const home = m.home === team;
  const us = (home ? m.home_goals : m.away_goals)!, them = (home ? m.away_goals : m.home_goals)!;
  return { result: us > them ? "W" : us < them ? "L" : "D", us, them, opponent: home ? m.away : m.home, home };
}

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, new Date(to).getTime() - now);
  if (left === 0) return <div className="countdown live"><span className="live-dot" />Kick-off</div>;
  const parts = [
    ["days", Math.floor(left / 86400000)],
    ["hrs", Math.floor(left / 3600000) % 24],
    ["min", Math.floor(left / 60000) % 60],
    ["sec", Math.floor(left / 1000) % 60],
  ] as const;
  return (
    <div className="countdown" role="timer" aria-label="Time to kick-off">
      {parts.map(([label, v]) => (
        <div key={label} className="cd-cell"><span className="cd-n">{String(v).padStart(2, "0")}</span><span className="cd-l">{label}</span></div>
      ))}
    </div>
  );
}

export function Form({ results, team }: { results: LeagueMatch[]; team: string }) {
  const last = results.filter((m) => m.home === team || m.away === team).slice(-5);
  return (
    <span className="form" aria-label="Last five results">
      {last.map((m, i) => {
        const o = outcome(m, team);
        return <i key={i} className={`f-${o.result}`} title={`${o.us}–${o.them} v ${o.opponent}`}>{o.result}</i>;
      })}
    </span>
  );
}

export function Home({ nudge, league, lineups, formations, users, isCoach, onOpenLineup, onOpenTeam, onLeague, onError }: {
  // a prompt shown under the hero, e.g. to set a PIN
  nudge?: ReactNode;
  league: LeagueInfo | null;
  lineups: Lineup[];
  formations: Formation[];
  users: User[];
  isCoach: boolean;
  onOpenLineup: (date: string | null) => void;
  // a team's page on the League tab
  onOpenTeam: (name: string) => void;
  onLeague: (l: LeagueInfo) => void;
  onError: (e: unknown) => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const data = league?.data;
  const refresh = () => {
    setRefreshing(true);
    api.refreshLeague().then(onLeague).catch(onError).finally(() => setRefreshing(false));
  };

  if (!data) {
    return (
      <div className="page">
        <div className="empty">
          {league?.error ? `Couldn't read the league page: ${league.error}` : "The league table hasn't loaded yet."}
          {isCoach && <div style={{ marginTop: 12 }}><button className="btn" onClick={refresh} disabled={refreshing}><RefreshCw size={15} />Try now</button></div>}
        </div>
      </div>
    );
  }

  const team = data.team;
  const ours = (m: LeagueMatch) => m.home === team || m.away === team;
  // a match stays "next" until an hour after kick-off, when the result is usually up
  const next = data.fixtures.find((m) => ours(m) && new Date(m.kickoff).getTime() + 3600000 > Date.now());
  const row = (name?: string) => data.table.find((r) => r.team === name);
  const me = row(team)!;
  const opponent = next ? (next.home === team ? next.away : next.home) : undefined;
  const them = row(opponent);
  const matchweek = new Set(data.results.map((m) => m.kickoff.slice(0, 10))).size + 1;
  const ourResults = data.results.filter(ours).reverse();
  const upcoming = data.fixtures.filter(ours).filter((m) => m !== next).slice(0, 4);

  const lineup = next && lineups.find((l) => l.name === next.kickoff.slice(0, 10));
  const formation = lineup && (formations.find((f) => f.id === lineup.data.formation_id) ?? formations[0]);
  const player = (id: number | null) => users.find((u) => u.id === id);

  const teamBlock = (t: string, r?: LeagueRow) => (
    <div className={`side ${t === team ? "us" : ""}`}>
      <span className="side-name">{t}</span>
      {r && <span className="side-meta">{ordinal(r.position)} · {r.points} pts</span>}
      <Form results={data.results} team={t} />
    </div>
  );

  return (
    <div className="matchday">
      <section className="hero">
        <div className="beam left" aria-hidden />
        <div className="beam right" aria-hidden />
        <svg className="hero-pitch" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden>
          <rect x="20" y="10" width="360" height="200" rx="4" />
          <line x1="200" y1="10" x2="200" y2="210" />
          <circle cx="200" cy="90" r="34" />
        </svg>
        <span className="hero-word" lang="am" aria-hidden>ቃተኛ</span>

        <div className="hero-inner">
          <div className="hero-club">
            <img className="hero-crest" src="/crest.svg" alt="" />
            <span className="club-name">Kategna FC <span className="est">Est. 2025</span></span>
          </div>
          {next && opponent ? (
            <div className="hero-match">
              <span className="eyebrow">Next match · Matchweek {matchweek}</span>
              <div className="fixture">
                {teamBlock(next.home, row(next.home))}
                <span className="vs">v</span>
                {teamBlock(next.away, row(next.away))}
              </div>
              <p className="when">
                {UK_DAY.format(new Date(next.kickoff))} · {UK_TIME.format(new Date(next.kickoff))} kick-off ·{" "}
                <a href={VENUE_MAP} target="_blank" rel="noreferrer"><MapPin size={14} />Euston, Somers Town</a>
              </p>
              <Countdown to={next.kickoff} />
              {them && (
                <p className="scout">{stakes(opponent, them, me)}</p>
              )}
            </div>
          ) : (
            <div className="hero-match">
              <span className="eyebrow">{data.name}</span>
              <div className="fixture"><div className="side us"><span className="side-name">Season over</span></div></div>
              <p className="when">We finished {ordinal(me.position)} with {me.points} points.</p>
            </div>
          )}
        </div>
      </section>

      <div className="md-install">{nudge}<InstallCard /></div>

      <div className="md-grid">
        <section className="md-card md-lineup">
          <header><h3>Our lineup{next ? ` · ${UK_DAY.format(new Date(next.kickoff))}` : ""}</h3>
            <button className="btn ghost small" onClick={() => onOpenLineup(next ? next.kickoff.slice(0, 10) : null)}>{lineup ? "Open" : isCoach ? "Plan it" : "Lineups"}<ArrowRight size={14} /></button>
          </header>
          {lineup && formation ? (
            <div className="md-pitch">
              <Pitch tokens={formation.data.slots.map((s, i) => ({ ...s, keeper: i === 0, label: player(lineup.data.starters[i])?.number ? String(player(lineup.data.starters[i])!.number) : s.label, name: player(lineup.data.starters[i]) ? `${callName(player(lineup.data.starters[i])!)}${player(lineup.data.starters[i])!.captain ? " (C)" : ""}` : "—", empty: !lineup.data.starters[i] }))} />
              {lineup.data.bench.length > 0 && <p className="muted bench">Bench: {lineup.data.bench.map((b) => player(b)).filter((u): u is User => !!u).map(kitName).join(", ")}</p>}
            </div>
          ) : (
            <div className="md-empty">
              <CalendarPlus size={26} strokeWidth={1.6} />
              <p>{isCoach ? "No lineup for this game yet." : "The coach hasn't posted the lineup yet."}</p>
              {isCoach && <button className="btn primary" onClick={() => onOpenLineup(next ? next.kickoff.slice(0, 10) : null)}>Plan the lineup</button>}
            </div>
          )}
        </section>

        <section className="md-card md-table">
          <header><h3>{data.name.split(" - ")[0]}</h3><span className="muted small">{data.name.split(" - ").slice(1).join(" · ")}</span></header>
          <table>
            <thead><tr><th>#</th><th className="t-team">Team</th><th>P</th><th className="wide">W</th><th className="wide">D</th><th className="wide">L</th><th>GD</th><th>Pts</th></tr></thead>
            <tbody>
              {data.table.map((r) => (
                <tr key={r.team} className={`clickable ${r.team === team ? "us" : r.team === opponent ? "next" : ""}`} onClick={() => onOpenTeam(r.team)}>
                  <td>{r.position}</td><td className="t-team">{r.team}{r.team === opponent && <span className="next-tag">next</span>}</td>
                  <td>{r.played}</td><td className="wide">{r.won}</td><td className="wide">{r.drawn}</td><td className="wide">{r.lost}</td>
                  <td>{r.goal_difference > 0 ? `+${r.goal_difference}` : r.goal_difference}</td><td className="pts">{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="md-card">
          <header><h3>Our results</h3><span className="muted small">{me.won}W {me.drawn}D {me.lost}L · {me.goals_for} scored</span></header>
          <ul className="matches">
            {ourResults.map((m) => {
              const o = outcome(m, team);
              return (
                <li key={m.kickoff}>
                  <span className={`badge-r r-${o.result}`}>{o.result}</span>
                  <span className="m-opp">{o.home ? "v" : "at"} {o.opponent}</span>
                  <span className="m-score">{o.us}–{o.them}</span>
                  <span className="m-date">{UK_DAY.format(new Date(m.kickoff))}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="md-card">
          <header><h3>Coming up</h3></header>
          <ul className="matches">
            {upcoming.map((m) => (
              <li key={m.kickoff}>
                <span className="m-time">{UK_TIME.format(new Date(m.kickoff))}</span>
                <span className="m-opp">{m.home === team ? "v" : "at"} {m.home === team ? m.away : m.home}</span>
                <span className="m-date">{UK_DAY.format(new Date(m.kickoff))}</span>
              </li>
            ))}
            {upcoming.length === 0 && <li className="muted">No more fixtures this season.</li>}
          </ul>
        </section>
      </div>

      <p className="sync-note">
        From <a href={league!.source ?? "#"} target="_blank" rel="noreferrer">PlayFootball's Players' Lounge</a>
        {league!.fetched_at && <>, updated {ago(league!.fetched_at)}</>}.
        {league!.error && <span className="sync-error"> The last check failed ({league!.error}), so this is the copy from before.</span>}
        {isCoach && <button className="btn ghost small" onClick={refresh} disabled={refreshing}><RefreshCw size={13} className={refreshing ? "spin" : ""} />Refresh</button>}
      </p>
    </div>
  );
}
