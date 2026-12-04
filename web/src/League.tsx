import { ChevronRight, NotebookPen, Plus, X } from "lucide-react";
import { useState } from "react";
import { EMPTY_TEAM, Formation, LeagueInfo, LeagueMatch, Tactic, Team, TeamData, api } from "./api";
import { Form, UK_DAY, UK_TIME, ordinal, outcome } from "./Home";
import { Empty, PageHead } from "./ui";

// The league table, and a page per team: their results, their games against us, what's coming
// up, and a scouting profile coaches write (style, formation, players, tactic boards, notes).

const gd = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

export function League({ league, teams, formations, tactics, isCoach, openTeam, onOpenTeam, onOpenTactic, onChanged, onError }: {
  league: LeagueInfo | null;
  teams: Team[];
  formations: Formation[];
  tactics: Tactic[];
  isCoach: boolean;
  openTeam: string | null;
  onOpenTeam: (name: string | null) => void;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const data = league?.data;
  if (!data) return <div className="page"><Empty>{league?.error ? `Couldn't read the league page: ${league.error}` : "The league table hasn't loaded yet."}</Empty></div>;
  const profiled = new Set(teams.filter((t) => hasProfile(t.data)).map((t) => t.name));

  if (openTeam && data.table.some((r) => r.team === openTeam)) {
    return (
      <TeamPage key={openTeam} name={openTeam} data={data} profile={teams.find((t) => t.name === openTeam) ?? null}
        formations={formations} tactics={tactics} isCoach={isCoach}
        onBack={() => onOpenTeam(null)} onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />
    );
  }

  return (
    <div className="page">
      <PageHead title="League" subtitle={data.name} />
      <section className="md-card md-table league-table">
        <table>
          <thead>
            <tr>
              <th>#</th><th className="t-team">Team</th><th>P</th><th className="wide">W</th><th className="wide">D</th><th className="wide">L</th>
              <th className="wide">GF</th><th className="wide">GA</th><th>GD</th><th>Pts</th><th className="wide">Form</th><th aria-hidden />
            </tr>
          </thead>
          <tbody>
            {data.table.map((r) => (
              <tr key={r.team} className={`clickable ${r.team === data.team ? "us" : ""}`} onClick={() => onOpenTeam(r.team)}>
                <td>{r.position}</td>
                <td className="t-team">
                  <button className="link-row" onClick={(e) => { e.stopPropagation(); onOpenTeam(r.team); }}>{r.team}</button>
                  {profiled.has(r.team) && <NotebookPen size={13} className="profiled" aria-label="Has a scouting profile" />}
                </td>
                <td>{r.played}</td><td className="wide">{r.won}</td><td className="wide">{r.drawn}</td><td className="wide">{r.lost}</td>
                <td className="wide">{r.goals_for}</td><td className="wide">{r.goals_against}</td>
                <td>{gd(r.goal_difference)}</td><td className="pts">{r.points}</td>
                <td className="wide"><Form results={data.results} team={r.team} /></td>
                <td className="chev"><ChevronRight size={16} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="muted small league-hint">Tap a team for their results{isCoach ? " and to write their scouting profile" : " and scouting profile"}.</p>
    </div>
  );
}

const hasProfile = (d: TeamData) => !!(d.style || d.formation_id || d.formation_note || d.players || d.tactic_ids.length || d.notes);

function TeamPage({ name, data, profile, formations, tactics, isCoach, onBack, onOpenTactic, onChanged, onError }: {
  name: string;
  data: NonNullable<LeagueInfo["data"]>;
  profile: Team | null;
  formations: Formation[];
  tactics: Tactic[];
  isCoach: boolean;
  onBack: () => void;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const us = data.team;
  const isUs = name === us;
  const row = data.table.find((r) => r.team === name)!;
  const plays = (m: LeagueMatch, t: string) => m.home === t || m.away === t;
  const results = data.results.filter((m) => plays(m, name)).reverse();
  const fixtures = data.fixtures.filter((m) => plays(m, name)).slice(0, 5);
  const meetings = isUs ? [] : data.results.filter((m) => plays(m, name) && plays(m, us));
  const nextMeeting = isUs ? undefined : data.fixtures.find((m) => plays(m, name) && plays(m, us));
  const record = meetings.map((m) => outcome(m, us).result);

  return (
    <div className="page">
      <PageHead back={{ label: "League", onClick: onBack }} title={name}
        subtitle={`${ordinal(row.position)} · ${row.points} pts from ${row.played} · ${row.won}W ${row.drawn}D ${row.lost}L · GD ${gd(row.goal_difference)}`}
        extra={<Form results={data.results} team={name} />} />

      <div className="team-grid">
        {!isUs && (
          <section className="md-card">
            <header>
              <h3>Against us</h3>
              {meetings.length > 0 && (
                <span className="muted small">
                  We've {["W", "D", "L"].map((r) => `${record.filter((x) => x === r).length}${r}`).join(" ")}
                </span>
              )}
            </header>
            <ul className="matches">
              {meetings.slice().reverse().map((m) => {
                const o = outcome(m, us);
                return (
                  <li key={m.kickoff}>
                    <span className={`badge-r r-${o.result}`}>{o.result}</span>
                    <span className="m-opp">{m.home} {m.home_goals}–{m.away_goals} {m.away}</span>
                    <span className="m-date">{UK_DAY.format(new Date(m.kickoff))}</span>
                  </li>
                );
              })}
              {nextMeeting && (
                <li>
                  <span className="m-time">{UK_TIME.format(new Date(nextMeeting.kickoff))}</span>
                  <span className="m-opp">{nextMeeting.home} v {nextMeeting.away}</span>
                  <span className="m-date">{UK_DAY.format(new Date(nextMeeting.kickoff))}</span>
                </li>
              )}
              {meetings.length === 0 && !nextMeeting && <li className="muted">No games against us this season.</li>}
            </ul>
          </section>
        )}

        {!isUs && (
          <Profile key={profile?.id ?? "none"} name={name} profile={profile} formations={formations} tactics={tactics}
            isCoach={isCoach} onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />
        )}

        <section className="md-card">
          <header><h3>Results</h3><span className="muted small">{row.goals_for} scored · {row.goals_against} conceded</span></header>
          <ul className="matches">
            {results.map((m) => {
              const o = outcome(m, name);
              return (
                <li key={m.kickoff} className={plays(m, us) && !isUs ? "with-us" : ""}>
                  <span className={`badge-r r-${o.result}`}>{o.result}</span>
                  <span className="m-opp">{o.home ? "v" : "at"} {o.opponent}</span>
                  <span className="m-score">{o.us}–{o.them}</span>
                  <span className="m-date">{UK_DAY.format(new Date(m.kickoff))}</span>
                </li>
              );
            })}
            {results.length === 0 && <li className="muted">No results yet.</li>}
          </ul>
        </section>

        <section className="md-card">
          <header><h3>Coming up</h3></header>
          <ul className="matches">
            {fixtures.map((m) => (
              <li key={m.kickoff} className={plays(m, us) && !isUs ? "with-us" : ""}>
                <span className="m-time">{UK_TIME.format(new Date(m.kickoff))}</span>
                <span className="m-opp">{m.home === name ? "v" : "at"} {m.home === name ? m.away : m.home}</span>
                <span className="m-date">{UK_DAY.format(new Date(m.kickoff))}</span>
              </li>
            ))}
            {fixtures.length === 0 && <li className="muted">No more fixtures this season.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

// The scouting profile: read by everyone, written by coaches.
function Profile({ name, profile, formations, tactics, isCoach, onOpenTactic, onChanged, onError }: {
  name: string;
  profile: Team | null;
  formations: Formation[];
  tactics: Tactic[];
  isCoach: boolean;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const saved = profile?.data ?? EMPTY_TEAM;
  const [draft, setDraft] = useState<TeamData | null>(null);
  const [saving, setSaving] = useState(false);
  const d = draft ?? saved;
  const set = (patch: Partial<TeamData>) => setDraft({ ...d, ...patch });
  const formation = formations.find((f) => f.id === d.formation_id);
  const linked = d.tactic_ids.map((id) => tactics.find((t) => t.id === id)).filter((t): t is Tactic => !!t);

  const save = () => {
    if (!draft) return;
    setSaving(true);
    (profile ? api.update("team", profile.id, name, draft) : api.create("team", name, draft))
      .then(() => { setDraft(null); onChanged(); })
      .catch(onError)
      .finally(() => setSaving(false));
  };

  if (!draft) {
    return (
      <section className="md-card profile">
        <header>
          <h3>Scouting profile</h3>
          {isCoach && <button className="btn small" onClick={() => setDraft({ ...saved })}><NotebookPen size={14} />{hasProfile(saved) ? "Edit" : "Write it"}</button>}
        </header>
        {!hasProfile(saved) ? (
          <p className="muted">{isCoach ? "Nothing yet. Note how they play, their shape and who to watch." : "The coaches haven't written about this team yet."}</p>
        ) : (
          <dl className="profile-list">
            {saved.style && <><dt>How they play</dt><dd className="prose">{saved.style}</dd></>}
            {(formation || saved.formation_note) && (
              <><dt>Formation</dt><dd>{formation && <strong>{formation.name}</strong>}{formation && saved.formation_note && " · "}{saved.formation_note}</dd></>
            )}
            {saved.players && <><dt>Players to watch</dt><dd className="prose">{saved.players}</dd></>}
            {linked.length > 0 && (
              <><dt>Tactics</dt><dd>
                <ul className="profile-tactics">
                  {linked.map((t) => <li key={t.id}><button className="link-row" onClick={() => onOpenTactic(t.id)}>{t.name}<ChevronRight size={14} /></button></li>)}
                </ul>
              </dd></>
            )}
            {saved.notes && <><dt>Notes</dt><dd className="prose">{saved.notes}</dd></>}
          </dl>
        )}
      </section>
    );
  }

  return (
    <section className="md-card profile editing">
      <header><h3>Scouting profile</h3></header>
      <div className="profile-form">
        <label className="field">How they play
          <textarea rows={4} maxLength={4000} value={d.style} placeholder="e.g. Press high from kick-off, long balls to a big striker, tire after 15 minutes"
            onChange={(e) => set({ style: e.target.value })} />
        </label>
        <div className="form-grid">
          <label className="field">Formation
            <select value={d.formation_id ?? ""} onChange={(e) => set({ formation_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Not sure</option>
              {formations.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label className="field">Anything it doesn't show
            <input maxLength={300} value={d.formation_note} placeholder="e.g. keeper comes out to play" onChange={(e) => set({ formation_note: e.target.value })} />
          </label>
        </div>
        <label className="field">Players to watch
          <textarea rows={3} maxLength={2000} value={d.players} placeholder="e.g. #9: quick, always goes left. Their keeper throws long."
            onChange={(e) => set({ players: e.target.value })} />
        </label>
        <div className="field">Tactics <span className="muted">· draw what they do on a tactic board, then link it here</span>
          <ul className="profile-tactics">
            {linked.map((t) => (
              <li key={t.id}>
                <span>{t.name}</span>
                <button className="btn icon ghost" onClick={() => set({ tactic_ids: d.tactic_ids.filter((x) => x !== t.id) })} aria-label={`Unlink ${t.name}`}><X size={16} /></button>
              </li>
            ))}
          </ul>
          {linked.length < 8 && tactics.some((t) => !d.tactic_ids.includes(t.id)) && (
            <label className="add-tactic">
              <Plus size={16} />
              <select value="" onChange={(e) => e.target.value && set({ tactic_ids: [...linked.map((t) => t.id), Number(e.target.value)] })} aria-label="Link a tactic">
                <option value="">Link a tactic…</option>
                {tactics.filter((t) => !d.tactic_ids.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <label className="field">Notes
          <textarea rows={3} maxLength={4000} value={d.notes} placeholder="Anything else: kit colours, how they reacted when behind…"
            onChange={(e) => set({ notes: e.target.value })} />
        </label>
        <div className="profile-actions">
          <button className="btn ghost" onClick={() => setDraft(null)} disabled={saving}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </section>
  );
}
