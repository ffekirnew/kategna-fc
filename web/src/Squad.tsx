import { FormEvent, useState } from "react";
import { Role, User, api } from "./api";
import { ConfirmButton } from "./ui";

export function Squad({ users, me, onChanged, onError }: {
  users: User[];
  me: User;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const isCoach = me.role === "coach";
  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h2>Squad</h2>
          <p className="muted">
            {isCoach ? "Coaches edit everything; players can only view. You create every account and give each person their password." : "Everyone on the team."}
          </p>
        </div>
      </div>
      {isCoach && <AddPlayer onAdded={onChanged} onError={onError} />}
      <ul className="squad">
        {users.map((u) => <Member key={u.id} user={u} me={me} onChanged={onChanged} onError={onError} />)}
      </ul>
    </div>
  );
}

function AddPlayer({ onAdded, onError }: { onAdded: () => void; onError: (e: unknown) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("player");
  const [added, setAdded] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    api.createUser({ name, email, password, role }).then(() => {
      setAdded(`Added ${name}. Send them ${email} and the password you set.`);
      setName(""); setEmail(""); setPassword(""); setRole("player");
      onAdded();
    }).catch(onError);
  };

  return (
    <form className="card add-player" onSubmit={submit}>
      <h3>Add someone</h3>
      <div className="form-grid">
        <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label className="field">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="field">Starting password
          <input value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} placeholder="8+ characters" autoComplete="off" />
        </label>
        <label className="field">Role
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="player">Player (view only)</option>
            <option value="coach">Coach (can edit)</option>
          </select>
        </label>
      </div>
      <div className="row end">
        {added && <span className="ok">{added}</span>}
        <button className="btn primary">Add to squad</button>
      </div>
    </form>
  );
}

function Member({ user, me, onChanged, onError }: { user: User; me: User; onChanged: () => void; onError: (e: unknown) => void }) {
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState("");
  const isCoach = me.role === "coach";
  const self = user.id === me.id;

  const setRole = (role: Role) => api.updateUser(user.id, { role }).then(onChanged).catch(onError);
  const unlink = () => api.telegramUnlink(user.id).then(onChanged).catch(onError);
  const reset = (e: FormEvent) => {
    e.preventDefault();
    api.updateUser(user.id, { password }).then(() => { setResetting(false); setPassword(""); }).catch(onError);
  };

  return (
    <li className="member">
      <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
      <span className="who">
        <strong>{user.name}{self && <span className="muted"> (you)</span>}{user.telegram && <span className="tg" title="Signs in through Telegram">Telegram</span>}</strong>
        <span className="muted">{user.email}</span>
      </span>
      {isCoach && !self ? (
        <select value={user.role} onChange={(e) => setRole(e.target.value as Role)} aria-label={`${user.name}'s role`}>
          <option value="player">Player</option>
          <option value="coach">Coach</option>
        </select>
      ) : (
        <span className={`role ${user.role}`}>{user.role === "coach" ? "Coach" : "Player"}</span>
      )}
      {isCoach && (
        <div className="member-actions">
          {resetting ? (
            <form className="row" onSubmit={reset}>
              <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" minLength={8} required autoFocus autoComplete="off" />
              <button className="btn primary">Set</button>
              <button type="button" className="btn ghost" onClick={() => setResetting(false)}>Cancel</button>
            </form>
          ) : (
            <>
              <button className="btn ghost" onClick={() => setResetting(true)}>{self ? "Change password" : "Reset password"}</button>
              {user.telegram && <button className="btn ghost" onClick={unlink}>Unlink Telegram</button>}
              {!self && <ConfirmButton label="Remove" confirm="Tap again to remove" onConfirm={() => api.deleteUser(user.id).then(onChanged).catch(onError)} />}
            </>
          )}
        </div>
      )}
    </li>
  );
}
