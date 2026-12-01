import { FormEvent, useState } from "react";
import { User, api, cleanUsername, firstName } from "./api";
import { initData } from "./telegram";

// Who last signed in on this phone, so a returning player only types their PIN. "login" is
// their Telegram username; phones from before usernames remembered an email, which still works.
const KEY = "kategna.login";
const OLD_KEY = "kategna.email";
type Known = { login: string; name: string };
const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; } };
const remembered = (): Known | null => {
  const old = read(OLD_KEY) as { email: string; name: string } | null;
  return (read(KEY) as Known | null) ?? (old ? { login: old.email, name: old.name } : null);
};
const remember = (login: string, name: string) => {
  try { localStorage.setItem(KEY, JSON.stringify({ login, name })); localStorage.removeItem(OLD_KEY); } catch { /* private mode */ }
};
const forget = () => { try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch { /* private mode */ } };

// The first thing players see: the crest on the floodlit stage, and as little else as possible.
// While there are no accounts yet, it's the form that creates the first coach.
export function Login({ setup, telegram, onDone }: { setup: boolean; telegram: boolean; onDone: (u: User) => void }) {
  const [known, setKnown] = useState(() => (setup ? null : remembered()));
  const [name, setName] = useState("");
  const [login, setLogin] = useState(known?.login ?? "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // In Telegram the launch data goes along, and the server checks the username is this person's.
      const u = setup ? await api.setup({ name, username: cleanUsername(login), pin }) : await api.login(cleanUsername(login), pin, initData);
      remember(u.username ?? cleanUsername(login), u.name);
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
              <button type="button" className="link" onClick={() => { forget(); setKnown(null); setLogin(""); }}>Not you?</button>
            </p>
          ) : (
            <>
              {setup && (
                <input aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
              )}
              <input aria-label="Telegram username" placeholder="Telegram username" value={login}
                onChange={(e) => { setLogin(e.target.value); setError(null); }} required autoFocus={!setup} autoComplete="username"
                autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            </>
          )}
          <input className="pin" type="password" inputMode="numeric" aria-label="PIN" placeholder={setup ? "Choose a PIN" : "PIN"}
            pattern="\d{4,6}" minLength={4} maxLength={6} value={pin} required autoFocus={!!known}
            autoComplete={setup ? "new-password" : "current-password"}
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setError(null); }} />
          {error && <p className="login-error" role="alert">{error}</p>}
          {telegram && !error && <p className="login-tg">Just this once: after this, Telegram signs you in.</p>}
          <button className="go" disabled={busy}>
            {busy ? "Signing in…" : setup ? "Create coach account" : "Sign in"}
          </button>
        </form>

        {!setup && (
          <div className="login-help">
            <button type="button" className="link" aria-expanded={help} onClick={() => setHelp(!help)}>Forgot your username or PIN?</button>
            {help && (
              <p className="help-text">
                Ask a coach: they can set you a new one in <strong>Squad</strong>.
                Your username is the one in Telegram's <strong>Settings</strong>, with or without the @.
                {!telegram && <> Or open Kategna from the team's <strong>Telegram bot</strong>, which signs you in without one.</>}
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
