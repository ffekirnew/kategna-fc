import { ArrowRight } from "lucide-react";
import { FormEvent, useState } from "react";
import { User, api, firstName } from "./api";

// The last email used on this phone, so a returning player only types their PIN.
const KEY = "kategna.email";
const remembered = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null") as { email: string; name: string } | null; } catch { return null; } };
const remember = (email: string, name: string) => { try { localStorage.setItem(KEY, JSON.stringify({ email, name })); } catch { /* private mode */ } };
const forget = () => { try { localStorage.removeItem(KEY); } catch { /* private mode */ } };

// The first thing players see: the crest on the floodlit stage, and as little else as possible.
// While there are no accounts yet, it's the form that creates the first coach.
export function Login({ setup, telegram, onDone }: { setup: boolean; telegram: boolean; onDone: (u: User) => void }) {
  const [known, setKnown] = useState(() => (setup ? null : remembered()));
  const [name, setName] = useState("");
  const [email, setEmail] = useState(known?.email ?? "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = setup ? await api.setup({ name, email, pin }) : await api.login(email, pin);
      remember(email, u.name);
      onDone(u);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="beam left" aria-hidden />
      <div className="beam right" aria-hidden />
      <svg className="login-pitch" viewBox="0 0 400 240" preserveAspectRatio="xMidYMax slice" aria-hidden>
        <rect x="20" y="20" width="360" height="400" rx="4" />
        <line x1="20" y1="200" x2="380" y2="200" />
        <circle cx="200" cy="200" r="46" />
      </svg>

      <main className="login-stage">
        <div className="login-crest">
          <span className="glow" aria-hidden />
          <img src="/crest.svg" alt="Kategna FC" />
        </div>
        <p className="login-est">Est. 2025</p>

        <form className="login-form" onSubmit={submit}>
          {known ? (
            <p className="welcome">
              Welcome back, <strong>{firstName(known.name)}</strong>
              <button type="button" className="link" onClick={() => { forget(); setKnown(null); setEmail(""); }}>Not you?</button>
            </p>
          ) : (
            <>
              {setup && (
                <input aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
              )}
              <input type="email" inputMode="email" aria-label="Email" placeholder="Email" value={email}
                onChange={(e) => setEmail(e.target.value)} required autoFocus={!setup} autoComplete="email" />
            </>
          )}
          <input className="pin" type="password" inputMode="numeric" aria-label="PIN" placeholder={setup ? "Choose a PIN" : "PIN"}
            pattern="\d{4,6}" minLength={4} maxLength={6} value={pin} required autoFocus={!!known}
            autoComplete={setup ? "new-password" : "current-password"}
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setError(null); }} />
          {error && <p className="login-error" role="alert">{error}</p>}
          {telegram && !error && <p className="login-tg">Just this once: after this, Telegram signs you in.</p>}
          <button className="go" disabled={busy}>
            {busy ? "…" : setup ? "Create coach account" : <>Let's go <ArrowRight size={18} strokeWidth={2.5} /></>}
          </button>
        </form>

        {!setup && (
          <div className="login-help">
            <button type="button" className="link" aria-expanded={help} onClick={() => setHelp(!help)}>Forgot your PIN?</button>
            {help && (
              <p className="help-text">
                Ask a coach: they can set you a new one in <strong>Squad</strong>.
                {!telegram && <> Or open Kategna from the team's <strong>Telegram bot</strong>, which signs you in without one.</>}
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
