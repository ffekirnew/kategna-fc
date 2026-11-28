import { FormEvent, useState } from "react";
import { User, api } from "./api";

// The login form, or, while there are no accounts yet, the form that creates the first coach.
export function Login({ setup, telegram, onDone }: { setup: boolean; telegram: boolean; onDone: (u: User) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(setup ? await api.setup({ name, email, password }) : await api.login(email, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <img className="crest big" src="/crest.svg" alt="Kategna FC crest" />
        <h1>Kategna FC</h1>
        <p className="muted">
          {setup
            ? "Create the first coach account."
            : telegram
              ? "Log in once with the email and password your coach gave you. After that, Telegram signs you in."
              : "Log in to see this week's lineup and tactics."}
        </p>
        {setup && (
          <label className="field">Your name
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </label>
        )}
        <label className="field">Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={!setup} autoComplete="email" />
        </label>
        <label className="field">Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
            minLength={setup ? 8 : undefined} autoComplete={setup ? "new-password" : "current-password"} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide" disabled={busy}>{setup ? "Create coach account" : "Log in"}</button>
      </form>
    </div>
  );
}
