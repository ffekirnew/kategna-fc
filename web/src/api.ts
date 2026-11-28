export type Role = "coach" | "player";
export interface User { id: number; name: string; email: string; role: Role; telegram: boolean }

// Pitch coordinates are percentages: x left to right, y from their goal (0) to ours (100).
export interface Point { x: number; y: number }
export interface Slot extends Point { label: string }
export interface Arrow { x1: number; y1: number; x2: number; y2: number; kind: "run" | "pass" }
export interface Frame { positions: Point[]; arrows: Arrow[] }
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
  tactic_id: number | null;
  starters: (number | null)[];
  bench: number[];
  notes: string;
}

export interface Doc<T> { id: number; name: string; data: T; updated_at: string }
export type Formation = Doc<FormationData>;
export type Tactic = Doc<TacticData>;
export type Lineup = Doc<LineupData>;
export type Kind = "formation" | "tactic" | "lineup";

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
  setup: (b: { name: string; email: string; password: string }) => request<User>("POST", "/setup", b),
  login: (email: string, password: string) => request<User>("POST", "/login", { email, password }),
  logout: () => request<void>("POST", "/logout"),
  me: () => request<User>("GET", "/me"),
  users: () => request<User[]>("GET", "/users"),
  createUser: (b: { name: string; email: string; password: string; role: Role }) => request<User>("POST", "/users", b),
  updateUser: (id: number, b: { name?: string; role?: Role; password?: string }) => request<User>("PATCH", `/users/${id}`, b),
  deleteUser: (id: number) => request<void>("DELETE", `/users/${id}`),
  telegramLogin: (init_data: string) => request<User>("POST", "/telegram/login", { init_data }),
  telegramLink: (init_data: string) => request<User>("POST", "/telegram/link", { init_data }),
  telegramUnlink: (id: number) => request<User>("DELETE", `/users/${id}/telegram`),
  list: <T>(kind: Kind) => request<Doc<T>[]>("GET", `/${kind}s`),
  create: <T>(kind: Kind, name: string, data: T) => request<Doc<T>>("POST", `/${kind}s`, { name, data }),
  update: <T>(kind: Kind, id: number, name: string, data: T) => request<Doc<T>>("PUT", `/${kind}s/${id}`, { name, data }),
  remove: (kind: Kind, id: number) => request<void>("DELETE", `/${kind}s/${id}`),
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
