import { ChevronDown, UserPlus, X } from "lucide-react";
import { FormEvent, useState } from "react";
import { POSITIONS, Position, Role, User, api, positionLabel, positionShort } from "./api";
import { Pitch } from "./Pitch";
import { ConfirmButton } from "./ui";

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
  const first = (u: User) => u.name.split(/\s+/)[0];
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
              {pick(primary).map((u) => <span key={u.id} className="zone-name">{first(u)}</span>)}
              {pick(secondary).map((u) => <span key={u.id} className="zone-name alt">{first(u)}</span>)}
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

export function Squad({ users, me, onChanged, onError }: {
  users: User[];
  me: User;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const isCoach = me.role === "coach";
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const groups = [
    ...POSITIONS.map((p) => ({ title: `${p.label}s`, people: users.filter((u) => u.primary_position === p.id) })),
    { title: "No position yet", people: users.filter((u) => !u.primary_position) },
  ].filter((g) => g.people.length);

  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h2>Squad</h2>
          <p className="muted">{users.length} {users.length === 1 ? "person" : "people"}{isCoach ? ". Tap someone to change their positions, role or password." : "."}</p>
        </div>
        {isCoach && <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={16} />Add someone</button>}
      </div>
      <DepthPitch users={users} />
      {groups.map((g) => (
        <section key={g.title} className="squad-group">
          <h3>{g.title}</h3>
          <ul className="squad">
            {g.people.map((u) => (
              <Member key={u.id} user={u} me={me} open={open === u.id} onToggle={() => setOpen(open === u.id ? null : u.id)}
                onChanged={onChanged} onError={onError} />
            ))}
          </ul>
        </section>
      ))}
      {adding && <AddPlayer onClose={() => setAdding(false)} onAdded={onChanged} onError={onError} />}
    </div>
  );
}

function AddPlayer({ onClose, onAdded, onError }: { onClose: () => void; onAdded: () => void; onError: (e: unknown) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("player");
  const [primary, setPrimary] = useState<Position | null>(null);
  const [secondary, setSecondary] = useState<Position | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    api.createUser({ name, email, password, role, primary_position: primary, secondary_position: secondary }).then(() => {
      setAdded(`Added ${name}. Send them ${email} and the password you set.`);
      setName(""); setEmail(""); setPassword(""); setRole("player"); setPrimary(null); setSecondary(null);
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
        <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></label>
        <label className="field">Email<input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <div className="form-grid two">
          <label className="field">Primary position
            <PositionSelect value={primary} onChange={setPrimary} label="Primary position" />
          </label>
          <label className="field">Secondary position
            <PositionSelect value={secondary} onChange={setSecondary} optional label="Secondary position" />
          </label>
        </div>
        <label className="field">Starting password
          <input value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} placeholder="8+ characters" autoComplete="off" />
        </label>
        <label className="field">Role
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="player">Player (view only)</option>
            <option value="coach">Coach (can edit)</option>
          </select>
        </label>
        {added && <p className="ok">{added}</p>}
        <div className="row end">
          <button type="button" className="btn" onClick={onClose}>Done</button>
          <button className="btn primary">Add to squad</button>
        </div>
      </form>
    </div>
  );
}

function Member({ user, me, open, onToggle, onChanged, onError }: {
  user: User; me: User; open: boolean; onToggle: () => void; onChanged: () => void; onError: (e: unknown) => void;
}) {
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState("");
  const isCoach = me.role === "coach";
  const self = user.id === me.id;

  const patch = (b: Parameters<typeof api.updateUser>[1]) => api.updateUser(user.id, b).then(onChanged).catch(onError);
  const unlink = () => api.telegramUnlink(user.id).then(onChanged).catch(onError);
  const reset = (e: FormEvent) => {
    e.preventDefault();
    api.updateUser(user.id, { password }).then(() => { setResetting(false); setPassword(""); }).catch(onError);
  };

  return (
    <li className={`member ${open ? "open" : ""}`}>
      <button className="member-row" onClick={isCoach ? onToggle : undefined} disabled={!isCoach} aria-expanded={isCoach ? open : undefined}>
        <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
        <span className="who">
          <strong>{user.name}{self && <span className="muted"> (you)</span>}</strong>
          <span className="muted">
            {user.primary_position ? positionLabel(user.primary_position) : "No position"}
            {user.secondary_position && ` · also ${positionLabel(user.secondary_position).toLowerCase()}`}
          </span>
        </span>
        {user.telegram && <span className="tg" title="Signs in through Telegram">Telegram</span>}
        {user.role === "coach" && <span className="role coach">Coach</span>}
        {isCoach && <ChevronDown size={18} className="member-chevron" />}
      </button>

      {isCoach && open && (
        <div className="member-panel">
          <div className="form-grid two">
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
          </div>
          <span className="muted small">{user.email}</span>
          {resetting ? (
            <form className="row" onSubmit={reset}>
              <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" minLength={8} required autoFocus autoComplete="off" />
              <button className="btn primary">Set</button>
              <button type="button" className="btn ghost" onClick={() => setResetting(false)}>Cancel</button>
            </form>
          ) : (
            <div className="row">
              <button className="btn" onClick={() => setResetting(true)}>{self ? "Change password" : "Reset password"}</button>
              {user.telegram && <button className="btn" onClick={unlink}>Unlink Telegram</button>}
              {!self && <ConfirmButton label="Remove" confirm="Tap again to remove" onConfirm={() => api.deleteUser(user.id).then(onChanged).catch(onError)} />}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
