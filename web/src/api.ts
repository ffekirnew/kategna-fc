export type Role = "coach" | "player";
export type Position = "keeper" | "defender" | "midfielder" | "winger" | "striker";
export const POSITIONS: { id: Position; label: string; short: string }[] = [
  { id: "keeper", label: "Keeper", short: "GK" },
  { id: "defender", label: "Defender", short: "DEF" },
  { id: "midfielder", label: "Midfielder", short: "MID" },
  { id: "winger", label: "Winger", short: "WNG" },
  { id: "striker", label: "Striker", short: "ST" },
];
// Kit style, as on the back of a shirt: the surname, and the number before it where there is one.
export const surname = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[parts.length - 1] : parts[0]).toUpperCase();
};
// What players are called in lineups, tables and the depth chart: their first name, with the
// last initial added when two people share one. The roster is set when the squad loads.
let roster: { id: number; name: string }[] = [];
export const setRoster = (users: { id: number; name: string }[]) => { roster = users; };
export const firstName = (name: string) => name.trim().split(/\s+/)[0];
export const callName = (u: { id: number; name: string }) => {
  const first = firstName(u.name);
  const twin = roster.some((r) => r.id !== u.id && firstName(r.name).toLowerCase() === first.toLowerCase());
  const parts = u.name.trim().split(/\s+/);
  return twin && parts.length > 1 ? `${first} ${parts[parts.length - 1][0].toUpperCase()}.` : first;
};
// with the shirt number in front, where there is one, and (C) after the captain
export const kitName = (u: { id: number; name: string; number: number | null; captain?: boolean }) =>
  `${u.number ? `${u.number} ` : ""}${callName(u)}${u.captain ? " (C)" : ""}`;

// "Mar 2024" from "2024-03" or "2024-03-14".
export const joinedLabel = (j: string | null) =>
  j ? new Date(`${j.slice(0, 7)}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "";

export const positionLabel = (p: Position | null) => POSITIONS.find((x) => x.id === p)?.label ?? "";
export const positionShort = (p: Position | null) => POSITIONS.find((x) => x.id === p)?.short ?? "";

export interface User {
  // their Telegram username, without the @; null for an account from before usernames
  id: number; name: string; username: string | null; role: Role; telegram: boolean;
  primary_position: Position | null; secondary_position: Position | null;
  number: number | null;
  // when they joined the club: "2024-03" or "2024-03-14"
  joined_on: string | null;
  // the club captain: one at a time
  captain: boolean;
  // false for an account still on its old password, which should set a PIN
  has_pin: boolean;
}

// Pitch coordinates are percentages: x left to right, y from their goal (0) to ours (100).
export interface Point { x: number; y: number }
export interface Slot extends Point { label: string }
export interface Arrow { x1: number; y1: number; x2: number; y2: number; kind: "run" | "pass" }
export interface Frame { positions: Point[]; arrows: Arrow[]; opponents?: Point[]; ball?: Point | null }
export interface Phase { frames: Frame[] }

export interface FormationData { description: string; slots: Slot[] }
export interface TacticData {
  description: string;
  formation_id: number | null;
  labels: string[];
  notes: string[];
  attack: Phase;
  defence: Phase;
}
export interface LineupData {
  formation_id: number;
  // the game's tactics in order: Tactic A, B, C...
  tactic_ids: number[];
  starters: (number | null)[];
  bench: number[];
  notes: string;
  // user id to in/maybe/out: set by coaches here, and by players with /in, /maybe, /out in Telegram
  availability: Record<string, "in" | "maybe" | "out">;
  // sent on save only: the availability this page loaded, so the server applies just our changes
  // and keeps what players said from Telegram meanwhile
  availability_base?: Record<string, "in" | "maybe" | "out">;
  // who played, for a game recorded afterwards; empty means the starters and bench
  played?: number[];
  // goals and assists in the game, per user id
  goals?: Record<string, number>;
  assists?: Record<string, number>;
}

// The league, synced from PlayFootball by the server. Kick-off times are ISO with the UK offset.
export interface LeagueRow {
  position: number; team: string; played: number; won: number; drawn: number; lost: number;
  goals_for: number; goals_against: number; goal_difference: number; points: number;
}
export interface LeagueMatch { kickoff: string; home: string; away: string; home_goals: number | null; away_goals: number | null }
export interface LeagueInfo {
  source: string | null;
  fetched_at: string | null;
  checked_at: string | null;
  error: string | null;
  data: { name: string; team: string; table: LeagueRow[]; results: LeagueMatch[]; fixtures: LeagueMatch[] } | null;
}

export type Topic = "pressing" | "defending" | "attacking" | "set-pieces" | "keeping" | "fitness" | "other";
export const TOPICS: { id: Topic; label: string }[] = [
  { id: "pressing", label: "Pressing" },
  { id: "defending", label: "Defending" },
  { id: "attacking", label: "Attacking" },
  { id: "set-pieces", label: "Set pieces" },
  { id: "keeping", label: "Goalkeeping" },
  { id: "fitness", label: "Fitness" },
  { id: "other", label: "Other" },
];
export interface ResourceData { url: string; topic: Topic; note: string }
// A coach's scouting profile of a league team; the doc's name is the team's name in the table.
export interface TeamData {
  style: string;
  formation_id: number | null;
  formation_note: string;
  players: string;
  tactic_ids: number[];
  notes: string;
}
export const EMPTY_TEAM: TeamData = { style: "", formation_id: null, formation_note: "", players: "", tactic_ids: [], notes: "" };

export interface Doc<T> { id: number; name: string; data: T; updated_at: string }
export type Formation = Doc<FormationData>;
export type Tactic = Doc<TacticData>;
export type Lineup = Doc<LineupData>;
export type Resource = Doc<ResourceData>;
export type Team = Doc<TeamData>;
export type Kind = "formation" | "tactic" | "lineup" | "resource" | "team";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = Array.isArray(err.detail)
      ? err.detail.map((d: { msg: string }) => d.msg).join("; ")
      : err.detail ?? res.statusText;
    throw new ApiError(res.status, detail);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  setupNeeded: () => request<{ needed: boolean }>("GET", "/setup"),
  setup: (b: { name: string; username: string; pin: string }) => request<User>("POST", "/setup", b),
  // init_data: Telegram's launch data in the Mini App, so the server can check the username is theirs
  login: (username: string, pin: string, init_data?: string) => request<User>("POST", "/login", { username, pin, init_data: init_data || null }),
  changePin: (current: string, pin: string) => request<User>("POST", "/me/pin", { current, new: pin }),
  logout: () => request<void>("POST", "/logout"),
  me: () => request<User>("GET", "/me"),
  users: () => request<User[]>("GET", "/users"),
  createUser: (b: { name: string; username: string; pin: string; role: Role; number: number | null; joined_on: string | null; primary_position: Position | null; secondary_position: Position | null }) =>
    request<User>("POST", "/users", b),
  updateUser: (id: number, b: { name?: string; username?: string; role?: Role; pin?: string; number?: number | null; joined_on?: string | null; captain?: boolean; primary_position?: Position | null; secondary_position?: Position | null }) =>
    request<User>("PATCH", `/users/${id}`, b),
  videoInfo: (url: string) => request<{ title: string; channel: string }>("GET", `/video-info?url=${encodeURIComponent(url)}`),
  deleteUser: (id: number) => request<void>("DELETE", `/users/${id}`),
  telegramLogin: (init_data: string) => request<User>("POST", "/telegram/login", { init_data }),
  telegramLink: (init_data: string) => request<User>("POST", "/telegram/link", { init_data }),
  telegramUnlink: (id: number) => request<User>("DELETE", `/users/${id}/telegram`),
  league: () => request<LeagueInfo>("GET", "/league"),
  refreshLeague: () => request<LeagueInfo>("POST", "/league/refresh"),
  list: <T>(kind: Kind) => request<Doc<T>[]>("GET", `/${kind}s`),
  create: <T>(kind: Kind, name: string, data: T) => request<Doc<T>>("POST", `/${kind}s`, { name, data }),
  update: <T>(kind: Kind, id: number, name: string, data: T) => request<Doc<T>>("PUT", `/${kind}s/${id}`, { name, data }),
  remove: (kind: Kind, id: number) => request<void>("DELETE", `/${kind}s/${id}`),
  // your own availability for a game still to come (null: not said); players can do this too
  setMyAvailability: (lineupId: number, status: "in" | "maybe" | "out" | null) =>
    request<Doc<LineupData>>("PUT", `/lineups/${lineupId}/availability`, { status }),
};

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Today if it's Thursday, otherwise the coming Thursday.
export function nextThursday(from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + ((4 - d.getDay() + 7) % 7));
  return isoDate(d);
}

export const longDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

export const clone = <T,>(v: T): T => structuredClone(v);

// What someone types as a Telegram username, as the server keeps it: no @, no spaces.
export const cleanUsername = (s: string) => s.trim().replace(/^@/, "").replace(/\s/g, "");
