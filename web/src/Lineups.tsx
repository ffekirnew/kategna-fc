import { CalendarPlus, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Formation, Lineup, LineupData, Position, Tactic, User, api, longDate, nextThursday, positionShort } from "./api";

// Which position a formation slot calls for, from its label (GK, LB, CM, RF, ...).
function slotPosition(label: string): Position {
  const l = label.toUpperCase();
  if (l === "GK") return "keeper";
  if (/B$/.test(l)) return "defender";
  if (/^(LM|RM|LW|RW|W)$/.test(l)) return "winger";
  if (/M$/.test(l)) return "midfielder";
  return "striker";
}

// People who play the slot's position first, then those who play it as a second choice.
function forSlot(users: User[], label: string): User[] {
  const want = slotPosition(label);
  const rank = (u: User) => (u.primary_position === want ? 0 : u.secondary_position === want ? 1 : 2);
  return [...users].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

const withPosition = (u: User) => (u.primary_position ? `${u.name} · ${positionShort(u.primary_position)}` : u.name);
import { Pitch } from "./Pitch";
import { ConfirmButton, Empty } from "./ui";

const firstName = (u?: User) => u?.name.split(/\s+/)[0];

export function Lineups({ lineups, formations, tactics, users, isCoach, onOpenTactic, onChanged, onError }: {
  lineups: Lineup[];
  formations: Formation[];
  tactics: Tactic[];
  users: User[];
  isCoach: boolean;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const thursday = nextThursday();
  // Open this Thursday's lineup if there is one, else the most recent.
  const [openId, setOpenId] = useState<number | null>(null);
  useEffect(() => {
    if (openId !== null && lineups.some((l) => l.id === openId)) return;
    setOpenId((lineups.find((l) => l.name === thursday) ?? lineups.find((l) => l.name >= thursday) ?? lineups[0])?.id ?? null);
  }, [lineups]);

  const create = (date: string) => {
    const f = formations.find((x) => x.name === "2-2-1") ?? formations[0];
    const data: LineupData = { formation_id: f.id, tactic_id: null, starters: Array(6).fill(null), bench: [], notes: "" };
    api.create("lineup", date, data).then((l) => { onChanged(); setOpenId(l.id); }).catch(onError);
  };

  const open = lineups.find((l) => l.id === openId);
  const hasThursday = lineups.some((l) => l.name === thursday);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Lineup</h2>
          <p className="muted">Who starts where, and who's on the bench.</p>
        </div>
        <div className="row">
          {lineups.length > 0 && (
            <select value={openId ?? ""} onChange={(e) => setOpenId(Number(e.target.value))} aria-label="Match">
              {lineups.map((l) => (
                <option key={l.id} value={l.id}>{longDate(l.name)}{l.name === thursday ? " (this Thursday)" : ""}</option>
              ))}
            </select>
          )}
          {isCoach && !hasThursday && (
            <button className="btn primary" onClick={() => create(thursday)}><CalendarPlus size={16} />Plan {longDate(thursday)}</button>
          )}
        </div>
      </div>
      {open ? (
        <LineupView key={open.id} lineup={open} formations={formations} tactics={tactics} users={users}
          isCoach={isCoach} onOpenTactic={onOpenTactic} onChanged={onChanged} onError={onError} />
      ) : (
        <Empty>{isCoach ? "No lineups yet. Plan this Thursday's game to start." : "Your coach hasn't posted a lineup yet."}</Empty>
      )}
    </div>
  );
}

function LineupView({ lineup, formations, tactics, users, isCoach, onOpenTactic, onChanged, onError }: {
  lineup: Lineup;
  formations: Formation[];
  tactics: Tactic[];
  users: User[];
  isCoach: boolean;
  onOpenTactic: (id: number) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const [date, setDate] = useState(lineup.name);
  const [data, setData] = useState(lineup.data);
  const [selected, setSelected] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);

  const formation = formations.find((f) => f.id === data.formation_id) ?? formations[0];
  const tactic = tactics.find((t) => t.id === data.tactic_id);
  const byId = (id: number | null) => users.find((u) => u.id === id);
  const change = (next: LineupData) => { setData(next); setDirty(true); };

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

  const save = () => api.update("lineup", lineup.id, date, data).then(() => { setDirty(false); onChanged(); }).catch(onError);
  const remove = () => api.remove("lineup", lineup.id).then(onChanged).catch(onError);

  const tokens = formation.data.slots.map((s, i) => {
    const u = byId(data.starters[i]);
    return { ...s, keeper: i === 0, name: firstName(u) ?? (isCoach ? "Tap to pick" : "—"), empty: !u };
  });
  const unpicked = users.filter((u) => !data.starters.includes(u.id) && !data.bench.includes(u.id));

  return (
    <div className="split">
      <div className="pitch-wrap">
        <Pitch tokens={tokens} selected={isCoach ? selected : null} onSelect={isCoach ? setSelected : undefined} />
        {isCoach && <p className="hint">Tap a position, then pick a player for it.</p>}
      </div>

      <div className="side">
        {isCoach ? (
          <div className="form-grid">
            <label className="field">Match date
              <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setDirty(true); }} />
            </label>
            <label className="field">Formation
              <select value={data.formation_id} onChange={(e) => change({ ...data, formation_id: Number(e.target.value) })}>
                {formations.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
            <label className="field">Tactic
              <select value={data.tactic_id ?? ""} onChange={(e) => change({ ...data, tactic_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">None</option>
                {tactics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          </div>
        ) : (
          <p className="facts">
            <strong>{longDate(lineup.name)}</strong> · {formation.name}
          </p>
        )}

        {tactic && (
          <button className="btn tactic-link" onClick={() => onOpenTactic(tactic.id)}>
            Tactic: <strong>{tactic.name}</strong><ChevronRight size={16} />
          </button>
        )}

        <div className="field">Starting six
          <ol className="notes">
            {formation.data.slots.map((s, i) => (
              <li key={i} className={selected === i ? "selected" : ""} onClick={() => setSelected(i)}>
                <span className={`badge ${i === 0 ? "keeper" : ""}`}>{s.label}</span>
                {isCoach ? (
                  <select value={data.starters[i] ?? ""} onFocus={() => setSelected(i)}
                    onChange={(e) => assign(i, e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Nobody yet</option>
                    {forSlot(users, s.label).map((u) => <option key={u.id} value={u.id}>{withPosition(u)}</option>)}
                  </select>
                ) : (
                  <span className={byId(data.starters[i]) ? "" : "muted"}>{byId(data.starters[i])?.name ?? "—"}</span>
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="field">Bench (rolling subs)
          <div className="chips">
            {data.bench.map((id) => (
              <button key={id} className="chip on" disabled={!isCoach} onClick={() => toggleBench(id)}>{byId(id)?.name ?? "Removed player"}</button>
            ))}
            {data.bench.length === 0 && !isCoach && <span className="muted">Nobody on the bench.</span>}
          </div>
          {isCoach && unpicked.length > 0 && (
            <>
              <span className="sublabel">Not picked: tap to add to the bench, or choose a position above.</span>
              <div className="chips">
                {unpicked.map((u) => (
                  <button key={u.id} className={`chip ${selected !== null ? "assignable" : ""}`}
                    onClick={() => (selected !== null && data.starters[selected] === null ? assign(selected, u.id) : toggleBench(u.id))}>
                    {withPosition(u)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="field">Notes for the team
          {isCoach
            ? <textarea rows={3} value={data.notes} placeholder="Kick-off time, pitch, bibs, who brings the ball…"
                onChange={(e) => change({ ...data, notes: e.target.value })} />
            : <p className="prose">{data.notes || <span className="muted">No notes.</span>}</p>}
        </div>

        {isCoach && (
          <div className="row end">
            <ConfirmButton label="Delete lineup" confirm="Tap again to delete" onConfirm={remove} />
            <button className="btn primary" disabled={!dirty} onClick={save}>{dirty ? "Save lineup" : "Saved"}</button>
          </div>
        )}
      </div>
    </div>
  );
}
