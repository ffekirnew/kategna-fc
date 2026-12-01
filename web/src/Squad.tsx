import { UserPlus, X } from "lucide-react";
import { FormEvent, useId, useState } from "react";
import { Lineup, POSITIONS, Position, Role, User, api, callName, cleanUsername, joinedLabel, kitName, positionLabel, positionShort } from "./api";
import { Pitch } from "./Pitch";
import { ConfirmButton, PageHead } from "./ui";

function PositionSelect({ value, onChange, optional, label }: {
  value: Position | null; onChange: (p: Position | null) => void; optional?: boolean; label: string;
}) {
  return (
    <select value={value ?? ""} onChange={(e) => onChange((e.target.value || null) as Position | null)} aria-label={label}>
      <option value="">{optional ? "None" : "Not set"}</option>
      {POSITIONS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
    </select>
  );
}

export function PositionTags({ user }: { user: User }) {
  if (!user.primary_position) return null;
  return (
    <span className="pos-tags">
      <span className="pos primary" title={positionLabel(user.primary_position)}>{positionShort(user.primary_position)}</span>
      {user.secondary_position && <span className="pos" title={positionLabel(user.secondary_position)}>{positionShort(user.secondary_position)}</span>}
    </span>
  );
}

// Where each position's names sit on the depth pitch, in pitch percentages (their goal at the
// top). Wingers are split down both flanks.
const ZONES: { pos: Position; x: number; y: number; side?: 0 | 1 }[] = [
  { pos: "striker", x: 50, y: 16 },
  { pos: "winger", x: 17, y: 36, side: 0 },
  { pos: "winger", x: 83, y: 36, side: 1 },
  { pos: "midfielder", x: 50, y: 46 },
  { pos: "defender", x: 50, y: 68 },
  { pos: "keeper", x: 50, y: 88 },
];
// The pitch drawing's viewBox is 68 x 104 with a 2-unit margin round a 64 x 100 pitch.
const left = (x: number) => `${((x * 0.64 + 2) / 68) * 100}%`;
const top = (y: number) => `${((y + 2) / 104) * 100}%`;

// How many players a position needs before it counts as covered, for a squad rotating six.
const NEEDED: Record<Position, number> = { keeper: 2, defender: 3, midfielder: 3, winger: 3, striker: 2 };

function DepthPitch({ users }: { users: User[] }) {
  return (
    <section className="depth" aria-label="Squad depth by position">
      <div className="depth-pitch">
        <Pitch tokens={[]} />
        {ZONES.map((z, k) => {
          const primary = users.filter((u) => u.primary_position === z.pos);
          const secondary = users.filter((u) => u.secondary_position === z.pos);
          // wingers alternate between the two flanks so neither side is crowded
          const pick = <T,>(list: T[]) => (z.side === undefined ? list : list.filter((_, i) => i % 2 === z.side));
          const total = primary.length + secondary.length;
          const level = primary.length >= NEEDED[z.pos] ? "ok" : total >= NEEDED[z.pos] ? "thin" : "short";
          return (
            <div key={k} className="zone" style={{ left: left(z.x), top: top(z.y) }}>
              {z.side !== 1 && (
                <span className={`zone-head ${level}`} title={`${primary.length} play here first, ${secondary.length} as a second position`}>
                  {positionShort(z.pos)} <b>{primary.length}</b>{secondary.length > 0 && <i>+{secondary.length}</i>}
                </span>
              )}
              {pick(primary).map((u) => <span key={u.id} className="zone-name">{kitName(u)}</span>)}
              {pick(secondary).map((u) => <span key={u.id} className="zone-name alt">{kitName(u)}</span>)}
              {z.side === undefined && total === 0 && <span className="zone-name empty">Nobody</span>}
            </div>
          );
        })}
      </div>
      <p className="depth-key">
        <span><b className="dot ok" />Covered</span><span><b className="dot thin" />Only with second choices</span><span><b className="dot short" />Short</span>
        <span className="muted">Bold: first position. Faded: second position.</span>
      </p>
      {users.some((u) => !u.primary_position) && (
        <p className="muted small">{users.filter((u) => !u.primary_position).length} without a position aren't on the pitch.</p>
      )}
    </section>
  );
}

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);
const shirtNumber = (v: string) => (v === "" ? null : Math.min(99, Math.max(1, Number(v.replace(/\D/g, "")) || 1)));

// The back of the white home shirt: set-in sleeves, a red crew collar, red cuffs and side
// seams, soft fabric shading, the first name arched across the shoulders and a bold number.
export function Shirt({ user }: { user: User }) {
  const id = useId().replace(/:/g, "");
  const name = callName(user).toUpperCase();
  // number 1 is the keeper, who plays in black
  const keeper = user.number === 1;
  const body =
    "M41 9 Q60 17 79 9 L99 15 Q111 20 118 41 L105 55 Q97 50 91 46 Q93 86 92 123 Q60 130 28 123 Q27 86 29 46 Q23 50 15 55 L2 41 Q9 20 21 15 Z";
  return (
    <svg className={`shirt ${keeper ? "keeper" : ""}`} viewBox="0 0 120 132" role="img" aria-label={`${user.name}${user.number ? `, number ${user.number}` : ""}`}>
      <defs>
        <clipPath id={`${id}c`}><path d={body} /></clipPath>
        {/* light from the left: the far side and the edges of the body fall into shade */}
        <linearGradient id={`${id}s`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor={keeper ? "#111112" : "#e7e1d8"} />
          <stop offset="0.22" stopColor={keeper ? "#2e2e31" : "#ffffff"} />
          <stop offset="0.62" stopColor={keeper ? "#232325" : "#fbf9f6"} />
          <stop offset="1" stopColor={keeper ? "#0b0b0c" : "#dcd5ca"} />
        </linearGradient>
        <linearGradient id={`${id}v`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0.6" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.07" />
        </linearGradient>
        {/* a fine mesh, as on a match shirt */}
        <pattern id={`${id}m`} width="2.4" height="2.4" patternUnits="userSpaceOnUse">
          <circle cx="1.2" cy="1.2" r="0.42" fill={keeper ? "#fff" : "#000"} fillOpacity="0.05" />
        </pattern>
        <path id={`${id}a`} d="M30 44 Q60 33 90 44" />
      </defs>
      <path d={body} fill={`url(#${id}s)`} />
      <g clipPath={`url(#${id}c)`}>
        <rect width="120" height="132" fill={`url(#${id}m)`} />
        <rect width="120" height="132" fill={`url(#${id}v)`} />
        {/* folds where the sleeves meet the body, and down the back */}
        <path d="M29 46 Q34 70 31 98" stroke="#000" strokeOpacity="0.06" strokeWidth="3" fill="none" />
        <path d="M91 46 Q86 70 89 98" stroke="#000" strokeOpacity="0.08" strokeWidth="3" fill="none" />
        <path d="M58 20 Q55 70 60 126" stroke="#fff" strokeOpacity={keeper ? 0.06 : 0.45} strokeWidth="7" fill="none" />
        {/* red side seams and cuffs */}
        <path d="M31 47 Q30 86 30.5 123" stroke="#c22d25" strokeWidth="2.2" fill="none" />
        <path d="M89 47 Q90 86 89.5 123" stroke="#c22d25" strokeWidth="2.2" fill="none" />
        <path d="M2 41 L15 55 M118 41 L105 55" stroke="#c22d25" strokeWidth="5.5" fill="none" />
        {/* the captain's armband, on the left arm: from behind, that's the sleeve on our left */}
      </g>
      {/* the captain's armband, on the left arm: from behind, that's the sleeve on our left. It's
          drawn outside the clip and a little wider than the sleeve, so it wraps the arm and stands out. */}
      {user.captain && <Armband />}
      {/* the collar: a red band, with the inside of the neck behind it */}
      <path d="M41 9 Q60 17 79 9 Q60 13 41 9 Z" fill={keeper ? "#050505" : "#cfc6b9"} />
      <path d="M40 8.5 Q60 17.5 80 8.5" stroke="#c22d25" strokeWidth="3.6" fill="none" strokeLinecap="round" />
      <path d={body} fill="none" stroke={keeper ? "#000" : "#cdc5b9"} strokeWidth="0.8" strokeLinejoin="round" />
      {/* long surnames get a smaller size so they stay on the shoulders */}
      <text className="shirt-name" fontSize={name.length > 9 ? Math.max(6, (10 * 9) / name.length) : 10}>
        <textPath href={`#${id}a`} startOffset="50%">{name}</textPath>
      </text>
      <text className="shirt-number" x="60" y="99">{user.number ?? "–"}</text>
    </svg>
  );
}

// A yellow band across the left sleeve, parallel to the cuff, with a big C.
function Armband() {
  // the cuff runs along (0.68, 0.73); up the arm, towards the shoulder, is (0.73, -0.68)
  const at = (along: number, up: number) => `${3.4 + along * 0.68 + up * 0.73},${37.4 + along * 0.73 - up * 0.68}`;
  const band = [at(-1.6, 2.6), at(-1.6, 13.6), at(19.4, 13.6), at(19.4, 2.6)].join(" ");
  return (
    <g>
      <polygon points={band} fill="#000" fillOpacity="0.25" transform="translate(0.8 1.2)" />
      <polygon points={band} fill="#ffd21f" stroke="#a87a00" strokeWidth="0.9" strokeLinejoin="round" />
      <polyline points={`${at(-1.6, 4.4)} ${at(19.4, 4.4)}`} stroke="#d9a400" strokeWidth="1" />
      <polyline points={`${at(-1.6, 11.8)} ${at(19.4, 11.8)}`} stroke="#d9a400" strokeWidth="1" />
      <text x="15.4" y="38.4" transform="rotate(47 15.4 38.4)" textAnchor="middle" dominantBaseline="central"
        fontSize="10" fontWeight="900" fill="#2b1f00" fontFamily="Familjen Grotesk, sans-serif">C</text>
    </g>
  );
}

interface Stats { apps: number; goals: number; assists: number }
const NO_STATS: Stats = { apps: 0, goals: 0, assists: 0 };

// Who appeared in a game: the list recorded afterwards if there is one, else the lineup.
export const appeared = (l: Lineup): Set<number> =>
  new Set(l.data.played?.length ? l.data.played : [...l.data.starters, ...l.data.bench].filter((x): x is number => x !== null));

// Appearances, goals and assists from the games recorded in the app. An appearance is a
// start or a place on the bench, in a game that has been played.
function playerStats(lineups: Lineup[]): Map<number, Stats> {
  const today = new Date().toLocaleDateString("sv", { timeZone: "Europe/London" });
  const stats = new Map<number, Stats>();
  const get = (id: number) => stats.get(id) ?? (stats.set(id, { ...NO_STATS }), stats.get(id)!);
  for (const l of lineups) {
    if (l.name >= today) continue;
    for (const id of appeared(l)) get(id).apps++;
    for (const [id, n] of Object.entries(l.data.goals ?? {})) get(Number(id)).goals += n;
    for (const [id, n] of Object.entries(l.data.assists ?? {})) get(Number(id)).assists += n;
  }
  return stats;
}

type SortKey = "apps" | "goals" | "assists" | "ga";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "apps", label: "Apps" }, { id: "goals", label: "G" }, { id: "assists", label: "A" }, { id: "ga", label: "G+A" },
];

function StatsTable({ users, stats, onOpen }: { users: User[]; stats: Map<number, Stats>; onOpen: (id: number) => void }) {
  const [sort, setSort] = useState<SortKey>("ga");
  const value = (u: User) => {
    const s = stats.get(u.id) ?? NO_STATS;
    return sort === "ga" ? s.goals + s.assists : s[sort];
  };
  const rows = [...users].sort((a, b) => value(b) - value(a) || (a.number ?? 100) - (b.number ?? 100) || a.name.localeCompare(b.name));
  return (
    <section className="stats-card" aria-label="Player stats">
      <header>
        <h3>Stats</h3>
        <span className="muted small">From games recorded in the app</span>
      </header>
      <table className="stats-table">
        <thead>
          <tr>
            <th className="st-name">Player</th>
            {SORTS.map((c) => (
              <th key={c.id} aria-sort={sort === c.id ? "descending" : "none"}>
                <button className={sort === c.id ? "on" : ""} onClick={() => setSort(c.id)}>{c.label}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => {
            const s = stats.get(u.id) ?? NO_STATS;
            return (
              <tr key={u.id} onClick={() => onOpen(u.id)}>
                <td className="st-name">{kitName(u)}</td>
                <td>{s.apps}</td><td>{s.goals}</td><td>{s.assists}</td><td className="st-ga">{s.goals + s.assists}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export function Squad({ users, lineups, me, onChanged, onError }: {
  users: User[];
  lineups: Lineup[];
  me: User;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const isCoach = me.role === "coach";
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  // by shirt number; anyone without one at the end, by name
  const byNumber = [...users].sort((a, b) => (a.number ?? 1000) - (b.number ?? 1000) || a.name.localeCompare(b.name));
  const openUser = users.find((u) => u.id === open);
  const stats = playerStats(lineups);

  return (
    <div className="page">
      <PageHead title="Squad"
        subtitle={`${users.length} ${users.length === 1 ? "player" : "players"}${isCoach ? ". Tap a shirt to change someone's details." : "."}`}
        action={isCoach && <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={16} />Add</button>} />
      <div className="squad-layout">
        <DepthPitch users={users} />
        <section className="shirts" aria-label="Shirts">
          {byNumber.map((u) => (
            <button key={u.id} className="shirt-card" onClick={() => setOpen(u.id)}>
              <Shirt user={u} />
              <span className="shirt-who">
                <strong>{u.name}</strong>
                <span className="muted">
                  {u.primary_position ? positionShort(u.primary_position) : "No position"}
                  {u.secondary_position && ` / ${positionShort(u.secondary_position)}`}
                  {u.role === "coach" && " · Coach"}
                  {u.captain && " · Captain"}
                </span>
                {u.joined_on && <span className="muted since">since {joinedLabel(u.joined_on)}</span>}
                {stats.get(u.id) && <span className="card-stats">{statLine(stats.get(u.id)!)}</span>}
              </span>
            </button>
          ))}
        </section>
        <StatsTable users={users} stats={stats} onOpen={setOpen} />
      </div>
      {adding && <AddPlayer users={users} onClose={() => setAdding(false)} onAdded={onChanged} onError={onError} />}
      {openUser && <MemberSheet user={openUser} stats={stats.get(openUser.id) ?? NO_STATS} me={me} onClose={() => setOpen(null)} onChanged={onChanged} onError={onError} />}
    </div>
  );
}

function AddPlayer({ users, onClose, onAdded, onError }: { users: User[]; onClose: () => void; onAdded: () => void; onError: (e: unknown) => void }) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [number, setNumber] = useState("");
  const [joined, setJoined] = useState("");
  const [role, setRole] = useState<Role>("player");
  const [primary, setPrimary] = useState<Position | null>(null);
  const [secondary, setSecondary] = useState<Position | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const taken = users.find((u) => number !== "" && u.number === Number(number));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    api.createUser({ name, username, pin, role, number: shirtNumber(number), joined_on: joined || null, primary_position: primary, secondary_position: secondary }).then(() => {
      setAdded(`Added ${name}. They sign in as @${username} with PIN ${pin}, and can change the PIN under More.`);
      setName(""); setUsername(""); setPin(""); setNumber(""); setJoined(""); setRole("player"); setPrimary(null); setSecondary(null);
      onAdded();
    }).catch(onError);
  };

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet" onSubmit={submit} role="dialog" aria-label="Add someone">
        <div className="sheet-head">
          <h3>Add someone</h3>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <label className="field">Full name<input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="First and last name" /></label>
        <label className="field">Telegram username
          <UsernameInput value={username} onChange={setUsername} required />
        </label>
        <div className="form-grid two">
          <label className="field">Shirt number
            <input inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="1 to 99" />
            {taken && <span className="error">{taken.name} has {number}</span>}
          </label>
          <label className="field">Starting PIN
            <input className="pin-input" inputMode="numeric" pattern="\d{4,6}" minLength={4} value={pin} onChange={(e) => setPin(digits(e.target.value))}
              required placeholder="4 to 6 digits" autoComplete="off" />
          </label>
          <label className="field">Primary position
            <PositionSelect value={primary} onChange={setPrimary} label="Primary position" />
          </label>
          <label className="field">Secondary position
            <PositionSelect value={secondary} onChange={setSecondary} optional label="Secondary position" />
          </label>
          <label className="field">Joined the club <span className="muted">(month)</span>
            <input type="month" value={joined} max={new Date().toISOString().slice(0, 7)} onChange={(e) => setJoined(e.target.value)} />
          </label>
        </div>
        <label className="field">Role
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="player">Player (view only)</option>
            <option value="coach">Coach (can edit)</option>
          </select>
        </label>
        {added && <p className="ok">{added}</p>}
        <div className="row end">
          <button type="button" className="btn" onClick={onClose}>Done</button>
          <button className="btn primary" disabled={!!taken}>Add to squad</button>
        </div>
      </form>
    </div>
  );
}

const statLine = (s: Stats) => `${s.apps} app${s.apps === 1 ? "" : "s"} · ${s.goals} G · ${s.assists} A`;

function MemberSheet({ user, stats, me, onClose, onChanged, onError }: {
  user: User; stats: Stats; me: User; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void;
}) {
  const isCoach = me.role === "coach";
  const self = user.id === me.id;
  const [name, setName] = useState(user.name);
  const [number, setNumber] = useState(user.number ? String(user.number) : "");
  const [username, setUsername] = useState(user.username ?? "");
  const [pin, setPin] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const patch = (b: Parameters<typeof api.updateUser>[1], done?: string) =>
    api.updateUser(user.id, b).then(() => { onChanged(); if (done) setNote(done); }).catch(onError);

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet member-sheet" role="dialog" aria-label={user.name}>
        <div className="sheet-head">
          <h3>{user.name}{self && <span className="muted"> (you)</span>}</h3>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="member-top">
          <Shirt user={{ ...user, name, number: shirtNumber(number) }} />
          <div className="member-facts">
            <span>{user.primary_position ? positionLabel(user.primary_position) : "No position yet"}</span>
            {user.secondary_position && <span className="muted">Also {positionLabel(user.secondary_position).toLowerCase()}</span>}
            <span className="muted">{user.captain ? "Captain · " : ""}{user.role === "coach" ? "Coach" : "Player"}{user.telegram ? " · on Telegram" : ""}</span>
            {user.joined_on && <span className="muted">Joined {joinedLabel(user.joined_on)}</span>}
            {isCoach && <span className="muted small">{user.username ? `@${user.username}` : "No Telegram username yet"}</span>}
          </div>
        </div>
        <div className="member-stats">
          <div><strong>{stats.apps}</strong><span>Apps</span></div>
          <div><strong>{stats.goals}</strong><span>Goals</span></div>
          <div><strong>{stats.assists}</strong><span>Assists</span></div>
        </div>
        {isCoach && (
          <>
            <div className="form-grid two">
              <label className="field">Full name
                <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== user.name && patch({ name: name.trim() })} />
              </label>
              <label className="field">Telegram username
                <UsernameInput value={username} placeholder="Not set yet"
                  onBlur={() => username && username !== user.username && patch({ username })} onChange={setUsername} />
              </label>
              <label className="field">Shirt number
                <input inputMode="numeric" value={number} placeholder="None" onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  onBlur={() => shirtNumber(number) !== user.number && patch({ number: shirtNumber(number) })} />
              </label>
              <label className="field">Joined the club
                <input type="month" value={user.joined_on?.slice(0, 7) ?? ""} max={new Date().toISOString().slice(0, 7)}
                  onChange={(e) => patch({ joined_on: e.target.value || null })} />
              </label>
              <label className="field">Primary position
                <PositionSelect value={user.primary_position} onChange={(p) => patch({ primary_position: p })} label="Primary position" />
              </label>
              <label className="field">Secondary position
                <PositionSelect value={user.secondary_position} onChange={(p) => patch({ secondary_position: p })} optional label="Secondary position" />
              </label>
              {!self && (
                <label className="field">Role
                  <select value={user.role} onChange={(e) => patch({ role: e.target.value as Role })}>
                    <option value="player">Player (view only)</option>
                    <option value="coach">Coach (can edit)</option>
                  </select>
                </label>
              )}
              {!self && (
                <label className="field">Reset PIN
                  <span className="row">
                    <input className="pin-input" inputMode="numeric" value={pin} onChange={(e) => setPin(digits(e.target.value))} placeholder="New PIN" autoComplete="off" />
                    <button type="button" className="btn" disabled={pin.length < 4} onClick={() => patch({ pin }, `${user.name}'s PIN is now ${pin}. They're logged out everywhere else.`).then(() => setPin(""))}>Set</button>
                  </span>
                </label>
              )}
            </div>
            <button type="button" className={`btn captain-toggle ${user.captain ? "on" : ""}`} aria-pressed={user.captain}
              onClick={() => patch({ captain: !user.captain }, user.captain ? `${user.name} is no longer captain.` : `${user.name} is now captain.`)}>
              <span className="armband-swatch">C</span>{user.captain ? "Captain · tap to remove" : "Make captain"}
            </button>
            {note && <p className="ok">{note}</p>}
            {user.telegram && (
              <div className="row"><button className="btn" onClick={() => api.telegramUnlink(user.id).then(onChanged).catch(onError)}>Unlink Telegram</button></div>
            )}
            {!self && (
              <div className="danger-zone">
                <ConfirmButton label="Remove from squad" confirm="Tap again to remove" onConfirm={() => api.deleteUser(user.id).then(() => { onChanged(); onClose(); }).catch(onError)} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// A Telegram username, typed with or without its @: the @ is shown in front, not stored.
function UsernameInput({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void; required?: boolean; placeholder?: string; onBlur?: () => void }) {
  return (
    <span className="at-input">
      <span aria-hidden>@</span>
      <input value={value} onChange={(e) => onChange(cleanUsername(e.target.value))} pattern="[A-Za-z0-9_]{5,32}" maxLength={32}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" placeholder="username" {...rest} />
    </span>
  );
}
