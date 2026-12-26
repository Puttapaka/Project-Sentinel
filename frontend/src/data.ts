import type { Tick } from "./world";
import { SLOTS } from "./world";

/** Time, response time and state. A "Gap" also has the time monitoring resumed. */
export type Sample = [number, number | null, string, number?];
export type Service = {
  name: string;
  state: string;
  ms: number | null;
  t: number;
  detail: string;
  url: string;
  series: Sample[];
  uptime: number | null;
  heat: string[];
  avg: number | null;
  p95: number | null;
  p99: number | null;
};
export type Config = {
  threshold: number;
  cooldown: number;
  quietStart: number;
  quietEnd: number;
  native: boolean;
  muted: string[];
};
export type Incident = {
  id: number;
  name: string;
  state: string;
  start: number;
  end: number | null;
  detail: string;
};
export type Data = {
  items: Service[];
  simulation: Record<string, string>;
  settings: Config;
  tenant: string[] | null;
  lastReports?: Record<string, number>;
  regions: Record<string, Record<string, { code: number; ms: number }>>;
  incidents: Incident[];
};
export type Reading = { city: string; code: number | null; ms: number | null };
export type PublicSample = { id: string; t: number; readings: Record<string, Reading> };

export const WORD: Record<string, string> = { Up: "Reachable", Down: "Down", Slow: "Slow", Unknown: "Unknown" };
export const RANGES: [number, string][] = [
  [1, "Last hour"],
  [24, "Last 24 hours"],
  [168, "Last 7 days"],
  [720, "Last 30 days"],
];
export const ms = (v: number | null | undefined) => (v == null ? "No data" : v.toLocaleString() + " ms");
export const pct = (v: number | null) => (v == null ? "No data" : Number(v.toFixed(2)) + "%");
export const clock = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const when = (t: number) => {
  const d = new Date(t * 1000);
  return (d.toDateString() === new Date().toDateString() ? "Today" : d.toLocaleDateString([], { month: "short", day: "numeric" })) + ", " + clock(t);
};
export function lasted(seconds: number) {
  const m = Math.floor(seconds / 60);
  if (m < 1) return Math.max(0, Math.floor(seconds)) + " s";
  if (m < 60) return m + " min";
  return m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
}
export const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
export const codeState = (code: number | null) => (!code || code >= 500 ? "Down" : code >= 400 ? "Unknown" : "Up");
export const codeText = (code: number | null) =>
  !code ? "No response" : code >= 500 ? `Server error, HTTP ${code}` : code >= 400 ? `Inconclusive, HTTP ${code}` : `Reachable, HTTP ${code}`;

export type Moment = Tick & { t: number; until?: number };
const RANK = ["Up", "Unknown", "Slow", "Down"];
/**
 * One entry per tick on a ring, newest first. Crowded ranges keep each group's
 * worst check. Times without monitoring become a short run of empty ticks.
 */
export function moments(series: Sample[]): Moment[] {
  const runs: Sample[][] = [[]], gaps: Sample[] = [];
  for (const s of series)
    if (s[2] === "Gap") { gaps.push(s); runs.push([]); } else runs.at(-1)!.push(s);
  const width = gaps.length ? Math.max(1, Math.min(5, Math.floor(40 / gaps.length))) : 0;
  const total = series.length - gaps.length, room = Math.max(1, SLOTS - width * gaps.length), out: Moment[] = [];
  for (let r = runs.length - 1; r >= 0; r--) {
    const run = runs[r], count = Math.min(run.length, Math.max(1, Math.floor((room * run.length) / total)));
    for (let i = count; i > 0; i--) {
      const [t, value, state] = run
        .slice(Math.floor(((i - 1) * run.length) / count), Math.floor((i * run.length) / count))
        .reduce((a, b) => (RANK.indexOf(b[2]) - RANK.indexOf(a[2]) || (b[1] ?? 0) - (a[1] ?? 0)) >= 0 ? b : a);
      out.push({ t, ms: value, state });
    }
    const gap = gaps[r - 1];
    if (gap) for (let i = 0; i < width; i++) out.push({ t: gap[0], ms: null, state: "Gap", until: gap[3] });
  }
  return out.slice(0, SLOTS);
}
