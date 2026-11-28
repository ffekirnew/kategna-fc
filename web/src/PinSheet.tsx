import { X } from "lucide-react";
import { FormEvent, useState } from "react";
import { User, api } from "./api";

// Change your own PIN, or set one for the first time on an account that still has a password.
export function PinSheet({ me, onClose, onChanged }: { me: User; onClose: () => void; onChanged: (u: User) => void }) {
  const [current, setCurrent] = useState("");
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pin !== again) return setError("The two new PINs don't match.");
    setError(null);
    api.changePin(current, pin).then((u) => { setDone(true); onChanged(u); }).catch((err) => setError(err.message));
  };

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet" onSubmit={submit} role="dialog" aria-label={me.has_pin ? "Change my PIN" : "Set your PIN"}>
        <div className="sheet-head">
          <h3>{me.has_pin ? "Change my PIN" : "Set your PIN"}</h3>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {done ? (
          <>
            <p className="ok">Done. Use your new PIN next time you log in; you've been logged out on your other devices.</p>
            <div className="row end"><button type="button" className="btn primary" onClick={onClose}>Close</button></div>
          </>
        ) : (
          <>
            {!me.has_pin && <p className="muted">Your account still uses a password. Choose a PIN of 4 to 6 digits to log in with from now on.</p>}
            <label className="field">{me.has_pin ? "Current PIN" : "Your old password"}
              {me.has_pin
                ? <input className="pin-input" type="password" inputMode="numeric" value={current} onChange={(e) => setCurrent(digits(e.target.value))} required autoFocus autoComplete="current-password" />
                : <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoFocus autoComplete="current-password" />}
            </label>
            <div className="form-grid two">
              <label className="field">New PIN
                <input className="pin-input" type="password" inputMode="numeric" pattern="\d{4,6}" minLength={4} value={pin}
                  onChange={(e) => setPin(digits(e.target.value))} required placeholder="4 to 6 digits" autoComplete="new-password" />
              </label>
              <label className="field">New PIN again
                <input className="pin-input" type="password" inputMode="numeric" pattern="\d{4,6}" minLength={4} value={again}
                  onChange={(e) => setAgain(digits(e.target.value))} required autoComplete="new-password" />
              </label>
            </div>
            {error && <p className="error">{error}</p>}
            <div className="row end"><button className="btn primary">{me.has_pin ? "Change PIN" : "Set PIN"}</button></div>
          </>
        )}
      </form>
    </div>
  );
}
