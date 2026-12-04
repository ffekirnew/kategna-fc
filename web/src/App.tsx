import { BookOpen, CalendarDays, Download, KeyRound, Ellipsis, House, LayoutGrid, LogOut, LucideIcon, Route, Shirt, SquarePlay, Trophy, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError, Formation, LeagueInfo, Lineup, Resource, Tactic, Team, User, api, setRoster } from "./api";
import { Formations } from "./Formations";
import { Login } from "./Login";
import { Home } from "./Home";
import { League } from "./League";
import { MeContext } from "./ui";
import { Matchday, Season } from "./Season";
import { PinSheet } from "./PinSheet";
import { Resources } from "./Resources";
import { Rules } from "./Rules";
import { Squad } from "./Squad";
import { Tactics } from "./Tactics";
import { inTelegram, initData, startTelegram } from "./telegram";

type View = "home" | "matchday" | "season" | "league" | "tactics" | "resources" | "squad" | "formations" | "rules";
// The first four are used every week and sit in the phone's tab bar; the rest are under More.
const VIEWS: { id: View; label: string; icon: LucideIcon; main: boolean }[] = [
  { id: "home", label: "Home", icon: House, main: true },
  { id: "matchday", label: "Matchday", icon: Shirt, main: true },
  { id: "season", label: "Season", icon: CalendarDays, main: true },
  { id: "squad", label: "Squad", icon: Users, main: true },
  { id: "league", label: "League", icon: Trophy, main: false },
  { id: "tactics", label: "Tactics", icon: Route, main: false },
  { id: "resources", label: "Resources", icon: SquarePlay, main: false },
  { id: "formations", label: "Formations", icon: LayoutGrid, main: false },
  { id: "rules", label: "Rules", icon: BookOpen, main: false },
];

export function App() {
  // undefined while loading, null when logged out
  const [me, setMe] = useState<User | null | undefined>(undefined);
  const [setupNeeded, setSetupNeeded] = useState(false);

  // In Telegram, a linked account is signed in by Telegram itself; an unlinked one logs
  // in once with their Telegram username and PIN, which links it to this Telegram account.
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
  return <Club me={me} onMe={setMe} onLogout={() => api.logout().finally(() => setMe(null))} />;
}

function Club({ me, onMe, onLogout }: { me: User; onMe: (u: User) => void; onLogout: () => void }) {
  const [view, setView] = useState<View>("home");
  const [league, setLeague] = useState<LeagueInfo | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [formations, setFormations] = useState<Formation[]>([]);
  const [tactics, setTactics] = useState<Tactic[]>([]);
  const [lineups, setLineups] = useState<Lineup[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  // the team open on the League page, by name
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [pinSheet, setPinSheet] = useState(false);
  // the game open on the Season tab, by date
  const [gameDate, setGameDate] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tacticId, setTacticId] = useState<number | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isCoach = me.role === "coach";
  const current = VIEWS.find((v) => v.id === view)!;
  const go = (v: View) => {
    setView(v);
    setMore(false);
    if (v === "tactics") setTacticId(null);
    if (v === "season") setGameDate(null);
    if (v === "league") setOpenTeam(null);
    window.scrollTo({ top: 0 });
  };

  const onError = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const load = () =>
    Promise.all([
      api.users(), api.list<Formation["data"]>("formation"), api.list<Tactic["data"]>("tactic"),
      api.list<Lineup["data"]>("lineup"), api.list<Resource["data"]>("resource"), api.list<Team["data"]>("team"),
    ])
      .then(([u, f, t, l, r, tm]) => { setRoster(u); setUsers(u); setFormations(f); setTactics(t); setLineups(l); setResources(r); setTeams(tm); setLoaded(true); })
      .catch(onError);

  useEffect(() => {
    load();
    // the league loads on its own, so a slow PlayFootball sync never holds up the app
    api.league().then(setLeague).catch(() => {});
  }, []);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <img className="crest" src="/crest.svg" alt="" />
          <h1><span className="club">Kategna FC</span><span className="page-name">{current.label}</span></h1>
        </div>
        <nav className="tabs" aria-label="Views">
          {VIEWS.map((v) => (
            <button key={v.id} className={`${view === v.id ? "active" : ""} ${v.main ? "" : "secondary"}`} onClick={() => go(v.id)}>
              {v.label}
            </button>
          ))}
        </nav>
        <div className="me">
          <span className="who"><strong>{me.name}</strong><span className="muted">{isCoach ? "Coach" : "Player"}</span></span>
          <button className="btn icon ghost" onClick={onLogout} title="Log out" aria-label="Log out"><LogOut size={17} /></button>
        </div>
      </header>

      <MeContext.Provider value={me}>
      <main key={view} className={view === "home" ? "full" : ""}>
        {!loaded ? null : view === "home" ? (
          <Home
            nudge={!me.has_pin && (
              <button className="pin-nudge" onClick={() => setPinSheet(true)}>
                <KeyRound size={18} /><span><strong>Set your PIN.</strong> Logging in now uses a 4 to 6 digit PIN instead of a password.</span>
              </button>
            )}
            league={league} lineups={lineups} formations={formations} users={users} isCoach={isCoach}
            onOpenLineup={() => go("matchday")} onOpenTeam={(name) => { go("league"); setOpenTeam(name); }} onLeague={setLeague} onError={onError} />
        ) : view === "rules" ? (
          <Rules />
        ) : view === "resources" ? (
          <Resources resources={resources} isCoach={isCoach} onChanged={load} onError={onError} />
        ) : view === "matchday" ? (
          <Matchday league={league} lineups={lineups} formations={formations} tactics={tactics} users={users} isCoach={isCoach}
            onOpenTactic={(id) => { go("tactics"); setTacticId(id); }} onChanged={load} onError={onError} />
        ) : view === "season" ? (
          <Season league={league} lineups={lineups} formations={formations} tactics={tactics} users={users} isCoach={isCoach}
            openDate={gameDate} onOpenDate={(d) => { setGameDate(d); window.scrollTo({ top: 0 }); }}
            onOpenTactic={(id) => { go("tactics"); setTacticId(id); }} onChanged={load} onError={onError} />
        ) : view === "league" ? (
          <League league={league} teams={teams} formations={formations} tactics={tactics} isCoach={isCoach}
            openTeam={openTeam} onOpenTeam={(name) => { setOpenTeam(name); window.scrollTo({ top: 0 }); }}
            onOpenTactic={(id) => { go("tactics"); setTacticId(id); }} onChanged={load} onError={onError} />
        ) : view === "tactics" ? (
          <Tactics tactics={tactics} formations={formations} isCoach={isCoach} openId={tacticId} onOpen={setTacticId}
            onChanged={load} onError={onError} />
        ) : view === "formations" ? (
          <Formations formations={formations} isCoach={isCoach} onChanged={load} onError={onError} />
        ) : (
          <Squad users={users} lineups={lineups} me={me} onChanged={load} onError={onError} />
        )}
      </main>
      </MeContext.Provider>

      <nav className="tabbar" aria-label="Views">
        {VIEWS.filter((v) => v.main).map((v) => (
          <button key={v.id} className={view === v.id ? "active" : ""} onClick={() => go(v.id)} aria-current={view === v.id ? "page" : undefined}>
            <v.icon size={22} strokeWidth={view === v.id ? 2.4 : 1.9} /><span>{v.label}</span>
          </button>
        ))}
        <button className={!current.main || more ? "active" : ""} onClick={() => setMore(true)}>
          <Ellipsis size={22} strokeWidth={!current.main ? 2.4 : 1.9} /><span>More</span>
        </button>
      </nav>

      {more && (
        <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && setMore(false)}>
          <div className="sheet more-sheet" role="dialog" aria-label="More">
            <div className="more-me">
              <span className="avatar">{me.name.slice(0, 1).toUpperCase()}</span>
              <span className="who"><strong>{me.name}</strong><span className="muted">{isCoach ? "Coach" : "Player"}{me.username ? ` · @${me.username}` : ""}</span></span>
            </div>
            {VIEWS.filter((v) => !v.main).map((v) => (
              <button key={v.id} className={`more-item ${view === v.id ? "active" : ""}`} onClick={() => go(v.id)}>
                <v.icon size={20} /><span>{v.label}</span>
              </button>
            ))}
            <button className="more-item" onClick={() => { setMore(false); setPinSheet(true); }}>
              <KeyRound size={20} /><span>{me.has_pin ? "Change my PIN" : "Set your PIN"}</span>
            </button>
            <a className="more-item" href="/kategna-brand-kit.zip" download><Download size={20} /><span>Brand kit (zip)</span></a>
            <button className="more-item danger" onClick={onLogout}><LogOut size={20} /><span>Log out</span></button>
          </div>
        </div>
      )}

      {pinSheet && <PinSheet me={me} onClose={() => setPinSheet(false)} onChanged={(u) => { onMe(u); load(); }} />}

      {error && (
        <div className="toast" role="alert">
          <span>{error}</span>
          <button className="btn icon ghost" onClick={() => setError(null)} aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}
