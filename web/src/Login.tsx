import { FormEvent, useState } from "react";
import { User, api } from "./api";

// The login form, or, while there are no accounts yet, the form that creates the first coach.
// Accounts sign in with an email and a PIN of 4 to 6 digits; an account from before PINs
// can still use its old password, through "Use my old password".
export function Login({ setup, telegram, onDone }: { setup: boolean; telegram: boolean; onDone: (u: User) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [oldPassword, setOldPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(setup ? await api.setup({ name, email, pin }) : await api.login(email, pin));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      {/* the Home hero's stage: floodlights, a faint pitch and the club's name in Ge'ez */}
      <div className="beam left" aria-hidden />
      <div className="beam right" aria-hidden />
      <svg className="login-pitch" viewBox="0 0 400 240" preserveAspectRatio="xMidYMax slice" aria-hidden>
        <rect x="20" y="20" width="360" height="400" rx="4" />
        <line x1="20" y1="200" x2="380" y2="200" />
        <circle cx="200" cy="200" r="46" />
      </svg>
      <span className="login-word" lang="am" aria-hidden>ቃተኛ</span>

      <form className="login-card" onSubmit={submit}>
        <img className="crest big" src="/crest.svg" alt="Kategna FC crest" />
        <h1 className="club-name">Kategna FC <span className="est">Est. 2025</span></h1>
        <p className="login-sub">Euston Thursday 6's</p>
        <p className="login-note">
          {setup
            ? "Create the first coach account."
            : telegram
              ? "Log in once with your email and the PIN your coach gave you. After that, Telegram signs you in."
              : "Log in with your email and PIN."}
        </p>
        {setup && (
          <label className="field">Your name
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </label>
        )}
        <label className="field">Email
          <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={!setup} autoComplete="email" />
        </label>
        {oldPassword ? (
          <label className="field">Old password
            <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} required autoComplete="current-password" />
          </label>
        ) : (
          <label className="field">PIN
            <input className="pin-input" type="password" inputMode="numeric" pattern="\d{4,6}" maxLength={6} minLength={4}
              value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} required
              autoComplete={setup ? "new-password" : "current-password"} placeholder="4 to 6 digits" />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide" disabled={busy}>{setup ? "Create coach account" : "Log in"}</button>
        {!setup && (
          <button type="button" className="btn ghost small" onClick={() => { setOldPassword(!oldPassword); setPin(""); }}>
            {oldPassword ? "Use a PIN" : "Had a password before PINs? Use it once"}
          </button>
        )}
      </form>
    </div>
  );
}
