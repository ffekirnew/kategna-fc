import { ArrowDown, ArrowUp, CalendarPlus, Check, ChevronRight, HelpCircle, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Formation, LeagueInfo, Lineup, LineupData, Position, Tactic, User, api, longDate, nextThursday, positionShort, kitName, surname,
} from "./api";
import { Pitch } from "./Pitch";
import { ConfirmButton, Empty } from "./ui";

type Availability = "in" | "maybe" | "out";
const AVAILABILITY: { id: Availability; label: string; icon: typeof Check }[] = [
  { id: "in", label: "In", icon: Check },
  { id: "maybe", label: "Maybe", icon: HelpCircle },
  { id: "out", label: "Out", icon: X },
];
// sort order: in, maybe, not asked, out
const AVAIL_ORDER = (a?: Availability) => ({ in: 0, maybe: 1, out: 3 } as const)[a ?? "maybe"] + (a ? 0 : 1);

// Which position a formation slot calls for, from its label (GK, LB, CM, RF, ...).
function slotPosition(label: string): Position {
  const l = label.toUpperCase();
  if (l === "GK") return "keeper";
  if (/B$/.test(l)) return "defender";
  if (/^(LM|RM|LW|RW|W)$/.test(l)) return "winger";
  if (/M$/.test(l)) return "midfielder";
  return "striker";
}

const UK_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });

export function Matchday({ lineups, formations, tactics, users, league, isCoach, onOpenTactic, onChanged, onError }: {
  lineups: Lineup[];
  formations: Formation[];
  tactics: Tactic[];
  users: User[];
  league: LeagueInfo | null;
  isCoach: boolean;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const thursday = nextThursday();
  // Open this Thursday's game if it's planned, else the next one, else the most recent.
  const [openId, setOpenId] = useState<number | null>(null);
  useEffect(() => {
    if (openId !== null && lineups.some((l) => l.id === openId)) return;
    setOpenId((lineups.find((l) => l.name === thursday) ?? [...lineups].reverse().find((l) => l.name >= thursday) ?? lineups[0])?.id ?? null);
  }, [lineups]);

  const create = (date: string) => {
    const f = formations.find((x) => x.name === "2-2-1") ?? formations[0];
    const data: LineupData = { formation_id: f.id, tactic_ids: [], starters: Array(6).fill(null), bench: [], notes: "", availability: {} };
    api.create("lineup", date, data).then((l) => { onChanged(); setOpenId(l.id); }).catch(onError);
  };

  const open = lineups.find((l) => l.id === openId);
  const hasThursday = lineups.some((l) => l.name === thursday);

  return (
    <div className="page matchday-page">
      <div className="page-head">
        <div>
          <h2>Matchday</h2>
          <p className="muted">Who's available, the lineup and the plan for the game.</p>
        </div>
        <div className="row">
          {lineups.length > 1 && (
            <select value={openId ?? ""} onChange={(e) => setOpenId(Number(e.target.value))} aria-label="Game">
              {lineups.map((l) => <option key={l.id} value={l.id}>{longDate(l.name)}{l.name === thursday ? " (this Thursday)" : ""}</option>)}
            </select>
          )}
          {isCoach && !hasThursday && (
            <button className="btn primary" onClick={() => create(thursday)}><CalendarPlus size={16} />Plan {longDate(thursday)}</button>
          )}
        </div>
      </div>
      {open ? (
        <Game key={open.id} lineup={open} formations={formations} tactics={tactics} users={users} league={league}
          isCoach={isCoach} onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />
      ) : (
        <Empty>{isCoach ? "Nothing planned yet. Plan this Thursday's game to start." : "Your coach hasn't planned the next game yet."}</Empty>
      )}
    </div>
  );
}

function Game({ lineup, formations, tactics, users, league, isCoach, onOpenTactic, onChanged, onError }: {
  lineup: Lineup;
  formations: Formation[];
  tactics: Tactic[];
  users: User[];
  league: LeagueInfo | null;
  isCoach: boolean;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const [date, setDate] = useState(lineup.name);
  const [data, setData] = useState<LineupData>({ ...lineup.data, availability: lineup.data.availability ?? {} });
  const [selected, setSelected] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);

  const formation = formations.find((f) => f.id === data.formation_id) ?? formations[0];
  // the game's tactics in order; one deleted since is skipped
  const plan = data.tactic_ids.map((id) => tactics.find((t) => t.id === id)).filter((t): t is Tactic => !!t);
  const byId = (id: number | null) => users.find((u) => u.id === id);
  const avail = (u: User): Availability | undefined => data.availability[String(u.id)];
  const change = (next: LineupData) => { setData(next); setDirty(true); };

  // The league fixture on this date, if there is one.
  const team = league?.data?.team;
  const fixture = team
    ? [...league!.data!.fixtures, ...league!.data!.results].find((m) => m.kickoff.slice(0, 10) === date && (m.home === team || m.away === team))
    : undefined;

  const setAvailability = (u: User, a: Availability) => {
    const next = { ...data.availability };
    if (next[String(u.id)] === a) delete next[String(u.id)];
    else next[String(u.id)] = a;
    // someone who's out can't stay in the lineup
    const out = next[String(u.id)] === "out";
    change({
      ...data, availability: next,
      starters: out ? data.starters.map((s) => (s === u.id ? null : s)) : data.starters,
      bench: out ? data.bench.filter((b) => b !== u.id) : data.bench,
    });
  };
  // Putting someone in a slot takes them off the bench and out of any other slot.
  const assign = (slot: number, userId: number | null) => change({
    ...data,
    starters: data.starters.map((s, i) => (i === slot ? userId : s === userId ? null : s)),
    bench: data.bench.filter((b) => b !== userId),
  });
  const toggleBench = (userId: number) => change({
    ...data,
    starters: data.starters.map((s) => (s === userId ? null : s)),
    bench: data.bench.includes(userId) ? data.bench.filter((b) => b !== userId) : [...data.bench, userId],
  });

  // Available players who play the slot's position first; anyone who's out last.
  const forSlot = (label: string) => {
    const want = slotPosition(label);
    const p = (u: User) => (u.primary_position === want ? 0 : u.secondary_position === want ? 1 : 2);
    return [...users].sort((x, y) => AVAIL_ORDER(avail(x)) - AVAIL_ORDER(avail(y)) || p(x) - p(y) || x.name.localeCompare(y.name));
  };
  const optionLabel = (u: User) =>
    [u.name, u.primary_position && positionShort(u.primary_position), avail(u) === "out" ? "out" : avail(u) === "maybe" ? "maybe" : null]
      .filter(Boolean).join(" · ");

  const save = () => api.update("lineup", lineup.id, date, data).then(() => { setDirty(false); onChanged(); }).catch(onError);
  const remove = () => api.remove("lineup", lineup.id).then(onChanged).catch(onError);

  const counts = AVAILABILITY.map((a) => ({ ...a, n: users.filter((u) => avail(u) === a.id).length }));
  const notAsked = users.filter((u) => !avail(u)).length;
  const tokens = formation.data.slots.map((s, i) => {
    const u = byId(data.starters[i]);
    // a picked player shows their number in the circle and their surname beneath it
    return { ...s, label: u?.number ? String(u.number) : s.label, keeper: i === 0, name: u ? surname(u.name) : isCoach ? "Tap to pick" : "—", empty: !u };
  });
  const benchCandidates = users.filter((u) => !data.starters.includes(u.id) && !data.bench.includes(u.id) && avail(u) !== "out");

  return (
    <div className="game">
      <section className="game-banner">
        <div>
          <span className="eyebrow-dark">{longDate(date)}</span>
          <strong>{fixture ? `${fixture.home === team ? "v" : "at"} ${fixture.home === team ? fixture.away : fixture.home}` : "Kategna FC"}</strong>
          {fixture && <span className="muted">{UK_TIME.format(new Date(fixture.kickoff))} kick-off · Euston</span>}
        </div>
        {isCoach && (
          <label className="field compact">Date
            <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setDirty(true); }} />
          </label>
        )}
      </section>

      <section className="game-card">
        <header>
          <h3><span className="step">1</span>Available</h3>
          <span className="avail-summary">
            {counts.map((c) => <span key={c.id} className={`a-${c.id}`}>{c.n} {c.label.toLowerCase()}</span>)}
            {notAsked > 0 && <span className="a-none">{notAsked} not asked</span>}
          </span>
        </header>
        <ul className="avail-list">
          {[...users].sort((x, y) => AVAIL_ORDER(avail(x)) - AVAIL_ORDER(avail(y)) || x.name.localeCompare(y.name)).map((u) => (
            <li key={u.id} className={`avail-row ${avail(u) ? `is-${avail(u)}` : ""}`}>
              <span className="avail-who">
                <strong>{u.name}</strong>
                <span className="muted">{u.primary_position ? positionShort(u.primary_position) : ""}{u.secondary_position ? ` / ${positionShort(u.secondary_position)}` : ""}</span>
              </span>
              {isCoach ? (
                <span className="avail-toggle" role="radiogroup" aria-label={`Is ${u.name} available?`}>
                  {AVAILABILITY.map((a) => (
                    <button key={a.id} role="radio" aria-checked={avail(u) === a.id} className={`t-${a.id} ${avail(u) === a.id ? "on" : ""}`}
                      onClick={() => setAvailability(u, a.id)} title={a.label}>
                      <a.icon size={15} strokeWidth={2.6} /><span>{a.label}</span>
                    </button>
                  ))}
                </span>
              ) : (
                <span className={`avail-badge ${avail(u) ? `b-${avail(u)}` : ""}`}>{AVAILABILITY.find((a) => a.id === avail(u))?.label ?? "Not asked"}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="game-card">
        <header>
          <h3><span className="step">2</span>Lineup</h3>
          {!isCoach && <span className="muted">{formation.name}</span>}
        </header>
        {isCoach && (
          <div className="chips scroll-row" role="radiogroup" aria-label="Formation">
            {formations.map((f) => (
              <button key={f.id} role="radio" aria-checked={f.id === data.formation_id} className={`chip ${f.id === data.formation_id ? "on" : ""}`}
                onClick={() => change({ ...data, formation_id: f.id })}>{f.name}</button>
            ))}
          </div>
        )}
        <div className="lineup-pitch">
          <Pitch tokens={tokens} selected={isCoach ? selected : null} onSelect={isCoach ? setSelected : undefined} />
          {isCoach && <p className="hint">Tap a position, then pick a player. Available players are listed first.</p>}
        </div>
        <ol className="notes">
          {formation.data.slots.map((s, i) => (
            <li key={i} className={selected === i ? "selected" : ""} onClick={() => setSelected(i)}>
              <span className={`badge ${i === 0 ? "keeper" : ""}`}>{s.label}</span>
              {isCoach ? (
                <select value={data.starters[i] ?? ""} onFocus={() => setSelected(i)} onChange={(e) => assign(i, e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Nobody yet</option>
                  {forSlot(s.label).map((u) => <option key={u.id} value={u.id}>{optionLabel(u)}</option>)}
                </select>
              ) : (
                <span className={byId(data.starters[i]) ? "" : "muted"}>{byId(data.starters[i]) ? kitName(byId(data.starters[i])!) : "—"}</span>
              )}
            </li>
          ))}
        </ol>
        <div className="field">Bench (rolling subs)
          <div className="chips">
            {data.bench.map((id) => (
              <button key={id} className="chip on" disabled={!isCoach} onClick={() => toggleBench(id)}>{byId(id) ? kitName(byId(id)!) : "Removed player"}</button>
            ))}
            {data.bench.length === 0 && <span className="muted">Nobody on the bench yet.</span>}
          </div>
          {isCoach && benchCandidates.length > 0 && (
            <>
              <span className="sublabel">Tap to add to the bench:</span>
              <div className="chips">
                {benchCandidates.map((u) => (
                  <button key={u.id} className={`chip ${avail(u) === "in" ? "avail" : ""}`} onClick={() => toggleBench(u.id)}>
                    {kitName(u)}{u.primary_position && <span className="chip-pos">{positionShort(u.primary_position)}</span>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      <section className="game-card">
        <header>
          <h3><span className="step">3</span>Tactics</h3>
          {plan.length > 1 && <span className="muted">Start with A; switch when the game asks for it.</span>}
        </header>
        {plan.length === 0 && !isCoach && <p className="muted">No tactics picked for this game.</p>}
        <ol className="plan">
          {plan.map((t, i) => {
            const frame = t.data.attack.frames[0];
            const ids = plan.map((p) => p.id);
            const move = (to: number) => { const next = [...ids]; next.splice(i, 1); next.splice(to, 0, t.id); change({ ...data, tactic_ids: next }); };
            return (
              <li key={t.id} className="plan-item">
                <span className="plan-letter" aria-label={`Tactic ${String.fromCharCode(65 + i)}`}>{String.fromCharCode(65 + i)}</span>
                <button className="tactic-preview" onClick={() => onOpenTactic(t.id)}>
                  <div className="tp-pitch">
                    <Pitch small tokens={frame.positions.map((p, k) => ({ ...p, label: t.data.labels[k], keeper: k === 0 }))} arrows={frame.arrows} opponents={frame.opponents} ball={frame.ball} />
                  </div>
                  <div className="tp-text">
                    <strong>{t.name}</strong>
                    <span className="muted">{t.data.description}</span>
                    <span className="tp-open">Open<ChevronRight size={15} /></span>
                  </div>
                </button>
                {isCoach && (
                  <span className="plan-tools">
                    <button className="btn icon ghost" disabled={i === 0} onClick={() => move(i - 1)} aria-label="Move up"><ArrowUp size={16} /></button>
                    <button className="btn icon ghost" disabled={i === plan.length - 1} onClick={() => move(i + 1)} aria-label="Move down"><ArrowDown size={16} /></button>
                    <button className="btn icon ghost" onClick={() => change({ ...data, tactic_ids: ids.filter((x) => x !== t.id) })} aria-label={`Remove ${t.name}`}><X size={16} /></button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        {isCoach && plan.length < 8 && tactics.some((t) => !data.tactic_ids.includes(t.id)) && (
          <label className="add-tactic">
            <Plus size={16} />
            <select value="" onChange={(e) => e.target.value && change({ ...data, tactic_ids: [...plan.map((p) => p.id), Number(e.target.value)] })}
              aria-label={`Add Tactic ${String.fromCharCode(65 + plan.length)}`}>
              <option value="">Add Tactic {String.fromCharCode(65 + plan.length)}…</option>
              {tactics.filter((t) => !data.tactic_ids.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
      </section>

      <section className="game-card">
        <header><h3>Notes for the team</h3></header>
        {isCoach
          ? <textarea rows={3} value={data.notes} placeholder="Meet time, bibs, who brings the ball…" onChange={(e) => change({ ...data, notes: e.target.value })} />
          : <p className="prose">{data.notes || <span className="muted">No notes.</span>}</p>}
        {isCoach && <div className="row end"><ConfirmButton label="Delete this game" confirm="Tap again to delete" onConfirm={remove} /></div>}
      </section>

      {isCoach && dirty && (
        <div className="save-bar">
          <span>Unsaved changes</span>
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      )}
    </div>
  );
}
