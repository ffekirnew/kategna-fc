import { LogOut, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError, Formation, Lineup, Tactic, User, api } from "./api";
import { Formations } from "./Formations";
import { Lineups } from "./Lineups";
import { Login } from "./Login";
import { Squad } from "./Squad";
import { Tactics } from "./Tactics";
import { inTelegram, initData, startTelegram } from "./telegram";

type View = "lineup" | "tactics" | "formations" | "squad";
const VIEWS: { id: View; label: string }[] = [
  { id: "lineup", label: "Lineup" },
  { id: "tactics", label: "Tactics" },
  { id: "formations", label: "Formations" },
  { id: "squad", label: "Squad" },
];

export function App() {
  // undefined while loading, null when logged out
  const [me, setMe] = useState<User | null | undefined>(undefined);
  const [setupNeeded, setSetupNeeded] = useState(false);

  // In Telegram, a linked account is signed in by Telegram itself; an unlinked one logs
  // in once with email and password, and is linked to this Telegram account right after.
  const signedIn = async (u: User) => {
    if (inTelegram && !u.telegram) u = await api.telegramLink(initData).catch(() => u);
    setMe(u);
  };

  useEffect(() => {
    startTelegram();
    api.me().then(signedIn).catch(async (e) => {
      if (!(e instanceof ApiError && e.status === 401)) return setMe(null);
      if (inTelegram) {
        try {
          return setMe(await api.telegramLogin(initData));
        } catch {
          // not linked yet: fall through to the login form
        }
      }
      setSetupNeeded((await api.setupNeeded()).needed);
      setMe(null);
    });
  }, []);

  if (me === undefined) return null;
  if (me === null) return <Login setup={setupNeeded} telegram={inTelegram} onDone={(u) => { setSetupNeeded(false); signedIn(u); }} />;
  return <Club me={me} onLogout={() => api.logout().finally(() => setMe(null))} />;
}

function Club({ me, onLogout }: { me: User; onLogout: () => void }) {
  const [view, setView] = useState<View>("lineup");
  const [users, setUsers] = useState<User[]>([]);
  const [formations, setFormations] = useState<Formation[]>([]);
  const [tactics, setTactics] = useState<Tactic[]>([]);
  const [lineups, setLineups] = useState<Lineup[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tacticId, setTacticId] = useState<number | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isCoach = me.role === "coach";

  const onError = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const load = () =>
    Promise.all([api.users(), api.list<Formation["data"]>("formation"), api.list<Tactic["data"]>("tactic"), api.list<Lineup["data"]>("lineup")])
      .then(([u, f, t, l]) => { setUsers(u); setFormations(f); setTactics(t); setLineups(l); setLoaded(true); })
      .catch(onError);

  useEffect(() => { load(); }, []);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <img className="crest" src="/crest.svg" alt="" />
          <h1>Kategna FC</h1>
        </div>
        <nav className="tabs" aria-label="Views">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? "active" : ""} onClick={() => { setView(v.id); if (v.id === "tactics") setTacticId(null); }}>
              {v.label}
            </button>
          ))}
        </nav>
        <div className="me">
          <span className="who"><strong>{me.name}</strong><span className="muted">{isCoach ? "Coach" : "Player"}</span></span>
          <button className="btn icon ghost" onClick={onLogout} title="Log out" aria-label="Log out"><LogOut size={17} /></button>
        </div>
      </header>

      <main>
        {!loaded ? null : view === "lineup" ? (
          <Lineups lineups={lineups} formations={formations} tactics={tactics} users={users} isCoach={isCoach}
            onOpenTactic={(id) => { setTacticId(id); setView("tactics"); }} onChanged={load} onError={onError} />
        ) : view === "tactics" ? (
          <Tactics tactics={tactics} formations={formations} isCoach={isCoach} openId={tacticId} onOpen={setTacticId}
            onChanged={load} onError={onError} />
        ) : view === "formations" ? (
          <Formations formations={formations} isCoach={isCoach} onChanged={load} onError={onError} />
        ) : (
          <Squad users={users} me={me} onChanged={load} onError={onError} />
        )}
      </main>

      {error && (
        <div className="toast" role="alert">
          <span>{error}</span>
          <button className="btn icon ghost" onClick={() => setError(null)} aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}
