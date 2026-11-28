import { UserPlus, X } from "lucide-react";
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

const surname = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[parts.length - 1] : parts[0]).toUpperCase();
};
const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);
const shirtNumber = (v: string) => (v === "" ? null : Math.min(99, Math.max(1, Number(v.replace(/\D/g, "")) || 1)));

// The back of the white home shirt, with the surname and number printed in red.
export function Shirt({ user }: { user: User }) {
  const name = surname(user.name);
  return (
    <svg className="shirt" viewBox="0 0 100 104" role="img" aria-label={`${user.name}${user.number ? `, number ${user.number}` : ""}`}>
      <path className="shirt-body" d="M30 6 L40 2 Q50 9 60 2 L70 6 L96 22 L86 42 L76 36 L76 100 L24 100 L24 36 L14 42 L4 22 Z" />
      <path className="shirt-trim" d="M40 2 Q50 9 60 2" />
      <path className="shirt-trim" d="M96 22 L86 42 M4 22 L14 42" />
      <text className="shirt-name" x="50" y="34" textLength={name.length > 8 ? 46 : undefined} lengthAdjust="spacingAndGlyphs">{name}</text>
      <text className="shirt-number" x="50" y="80">{user.number ?? "–"}</text>
    </svg>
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
  // by shirt number; anyone without one at the end, by name
  const byNumber = [...users].sort((a, b) => (a.number ?? 1000) - (b.number ?? 1000) || a.name.localeCompare(b.name));
  const openUser = users.find((u) => u.id === open);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Squad</h2>
          <p className="muted">{users.length} {users.length === 1 ? "player" : "players"}{isCoach ? ". Tap a shirt to change someone's details." : "."}</p>
        </div>
        {isCoach && <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={16} />Add someone</button>}
      </div>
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
                </span>
              </span>
            </button>
          ))}
        </section>
      </div>
      {adding && <AddPlayer users={users} onClose={() => setAdding(false)} onAdded={onChanged} onError={onError} />}
      {openUser && <MemberSheet user={openUser} me={me} onClose={() => setOpen(null)} onChanged={onChanged} onError={onError} />}
    </div>
  );
}

function AddPlayer({ users, onClose, onAdded, onError }: { users: User[]; onClose: () => void; onAdded: () => void; onError: (e: unknown) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [number, setNumber] = useState("");
  const [role, setRole] = useState<Role>("player");
  const [primary, setPrimary] = useState<Position | null>(null);
  const [secondary, setSecondary] = useState<Position | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const taken = users.find((u) => number !== "" && u.number === Number(number));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    api.createUser({ name, email, pin, role, number: shirtNumber(number), primary_position: primary, secondary_position: secondary }).then(() => {
      setAdded(`Added ${name}. Send them their email and PIN ${pin}; they can change the PIN under More.`);
      setName(""); setEmail(""); setPin(""); setNumber(""); setRole("player"); setPrimary(null); setSecondary(null);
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
        <label className="field">Email<input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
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

function MemberSheet({ user, me, onClose, onChanged, onError }: {
  user: User; me: User; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void;
}) {
  const isCoach = me.role === "coach";
  const self = user.id === me.id;
  const [name, setName] = useState(user.name);
  const [number, setNumber] = useState(user.number ? String(user.number) : "");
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
            <span className="muted">{user.role === "coach" ? "Coach" : "Player"}{user.telegram ? " · on Telegram" : ""}</span>
            {isCoach && <span className="muted small">{user.email}</span>}
          </div>
        </div>
        {isCoach && (
          <>
            <div className="form-grid two">
              <label className="field">Full name
                <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== user.name && patch({ name: name.trim() })} />
              </label>
              <label className="field">Shirt number
                <input inputMode="numeric" value={number} placeholder="None" onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  onBlur={() => shirtNumber(number) !== user.number && patch({ number: shirtNumber(number) })} />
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
            {note && <p className="ok">{note}</p>}
            <div className="row">
              {user.telegram && <button className="btn" onClick={() => api.telegramUnlink(user.id).then(onChanged).catch(onError)}>Unlink Telegram</button>}
              {!self && <ConfirmButton label="Remove from squad" confirm="Tap again to remove" onConfirm={() => api.deleteUser(user.id).then(() => { onChanged(); onClose(); }).catch(onError)} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
