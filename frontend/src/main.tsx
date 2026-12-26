import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { ArrowLeft, CornersIn, CornersOut, Gear, Moon, Sun, X } from "@phosphor-icons/react";
import * as Dialog from "@radix-ui/react-dialog";
import "@fontsource-variable/geist";
import "./style.css";
import Stage from "./Stage";
import Chart from "./Chart";
import Replay from "./Replay";
import { AppIcon } from "./Icons";
import { COLORS, PLACES, SLOTS, type Beam, type Page, type Tick } from "./world";
import {
  RANGES, WORD, clock, codeState, codeText, lasted, mean, moments, ms, pct, when,
  type Config, type Data, type Incident, type PublicSample, type Service,
} from "./data";

const client = new QueryClient();
const PAGES: Page[] = ["Overview", "Analytics", "Regions", "Incidents"];
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} },
};

function Spark({ item }: { item: Service }) {
  const v = item.series.slice(-40).map((s) => s[1]), max = Math.max(...v.map((n) => n ?? 0), 1);
  let d = "", pen = false;
  v.forEach((n, i) => {
    if (n == null) return void (pen = false);
    d += `${pen ? "L" : "M"}${((i / Math.max(1, v.length - 1)) * 100).toFixed(1)} ${(23 - (n / max) * 20).toFixed(1)}`;
    pen = true;
  });
  return <svg className="spark" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true"><path d={d} /></svg>;
}
const Heat = ({ item }: { item: Service }) => (
  <span className="heat" aria-hidden="true">{item.heat.map((s, i) => <i key={i} className={s || "None"} />)}</span>
);

function App() {
  const [page, go] = useState<Page>("Overview");
  const [modal, show] = useState("");
  const [hours, setHours] = useState(() => (RANGES.some(([h]) => h === Number(store.get("range"))) ? Number(store.get("range")) : 168));
  const [region, setRegion] = useState("India"), [target, setTarget] = useState("Teams");
  const [tracked, setTracked] = useState(""), [origin, setOrigin] = useState<Page>("Overview");
  const [focus, setFocus] = useState(""), [scrub, setScrub] = useState<number | null>(null);
  const [light, setLight] = useState(store.get("sentinelTheme") === "light");
  const [wide, setWide] = useState(false), [busy, setBusy] = useState(false), [error, warn] = useState("");
  const [browser, setBrowser] = useState(store.get("alerts") === "yes");
  const [review, setReview] = useState<Incident | null>(null);
  const [now, tick] = useState(Date.now() / 1000);
  const panel = useRef<HTMLElement>(null);

  const network = useQuery<PublicSample>({
    queryKey: ["regional", target],
    enabled: page === "Regions",
    queryFn: async () => {
      const r = await fetch("/api/regional?service=" + encodeURIComponent(target), { method: "POST", headers: { "X-Sentinel": "1" } });
      if (!r.ok) throw Error(r.status === 403 ? "Public checks are turned off for this monitor." : "Public checks aren’t available right now. Trying again automatically.");
      return r.json();
    },
    staleTime: 10000,
    refetchInterval: 15000,
    retry: false,
  });
  const { data: d, isError, refetch } = useQuery<Data>({
    queryKey: ["status", hours],
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const r = await fetch("/api/status?hours=" + hours);
      if (!r.ok) throw Error();
      return r.json();
    },
    refetchInterval: 30000,
    retry: 1,
  });
  useEffect(() => {
    const events = new EventSource("/api/events");
    events.onmessage = () => client.invalidateQueries({ queryKey: ["status"] });
    const timer = setInterval(() => tick(Date.now() / 1000), 1000);
    const full = () => !document.fullscreenElement && setWide(false);
    document.addEventListener("fullscreenchange", full);
    return () => { events.close(); clearInterval(timer); document.removeEventListener("fullscreenchange", full); };
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = light ? "light" : "dark"; }, [light]);
  useEffect(() => { if (d && !COLORS[target] && d.items[0]) setTarget(d.items[0].name); }, [d, target]);

  // Browser alerts, only when the person turned them on in Settings
  useEffect(() => {
    if (!d) return;
    const { quietStart: a, quietEnd: b, muted, cooldown } = d.settings, h = new Date().getHours();
    const quiet = a <= b ? h >= a && h < b : h >= a || h < b;
    for (const i of [...d.incidents].reverse()) {
      const key = "alert" + i.id, value = String(i.end || i.start);
      if (
        browser && "Notification" in window && Notification.permission === "granted" && !quiet && !muted.includes(i.name) &&
        store.get(key) !== value && Date.now() / 1000 - Number(value) < 90 &&
        (i.end || Date.now() - Number(store.get("last" + i.name) || 0) > cooldown * 60000)
      ) {
        new Notification(i.end ? `${i.name} is reachable again` : `${i.name} is ${i.state.toLowerCase()}`, { body: i.detail });
        store.set("last" + i.name, String(Date.now()));
      }
      store.set(key, value);
    }
  }, [d, browser]);

  const last = d?.items[0]?.t || 0;
  const stale = !d || isError || !last || now - last > 150;
  const state = (i: Service) => (!stale && ["Down", "Slow"].includes(i.state) ? i.state : d!.simulation[i.name] || (stale ? "Unknown" : i.state));
  const history = useMemo(() => (d ? d.items.map((i) => moments(i.series)) : []), [d]);
  const states = d ? d.items.map(state) : [];
  const ticks = useMemo<Tick[][]>(
    () => history.map((h, i) => {
      const fake = d!.simulation[d!.items[i].name];
      return fake ? [{ ms: h[0]?.ms ?? null, state: states[i] }, ...h.slice(0, SLOTS - 1)] : h;
    }),
    [history, states.join()],
  );
  const sample = network.data, age = sample ? Math.max(0, Math.floor(now - sample.t)) : 0, expired = age >= 180;
  const readings = sample && !expired ? sample.readings : {};
  const beams = useMemo(
    () => Object.fromEntries(Object.entries(readings).map(([n, r]) => [n, { ms: r.ms, state: codeState(r.code) } as Beam])),
    [sample, expired],
  );

  async function post(path: string, body?: Config) {
    setBusy(true);
    warn("");
    try {
      const r = await fetch("/api/" + path, { method: "POST", headers: { "X-Sentinel": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw Error();
      await refetch();
      return true;
    } catch {
      warn("That didn’t go through. Check that the monitor is running, then try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const nav = (p: Page) => {
    go(p); setTracked(""); setFocus(""); setScrub(null); show("");
    panel.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  };
  // Choosing a service anywhere flies to its satellite and opens its details alongside
  const track = (name: string) => {
    if (name === tracked) return;
    if (!tracked) setOrigin(page);
    if (page !== "Overview") nav("Overview");
    show(""); setFocus(""); setTracked(name);
    panel.current?.scrollTo(0, 0);
    if (innerWidth <= 1100) window.scrollTo(0, 0);
  };
  // Move the keyboard to the details without scrolling the scene away
  const arrive = useCallback((el: HTMLButtonElement | null) => el?.focus({ preventScroll: true }), []);
  const leave = () => {
    const name = tracked;
    nav(origin);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row="${name}"]`)?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (!tracked || modal) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && leave();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  const toggleWide = () => {
    if (wide) { setWide(false); if (document.fullscreenElement) void document.exitFullscreen(); return; }
    nav("Overview"); setWide(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  if (!d)
    return <main className="boot"><h1>{isError ? "The monitor isn’t running" : "Connecting"}</h1><p>{isError ? "Start it with ./run.sh. This page connects by itself." : "Reading the latest checks."}</p></main>;

  const items = d.items, sim = Object.keys(d.simulation)[0] || "";
  const issues = items.filter((i) => ["Down", "Slow"].includes(state(i))).sort((a, b) => Number(state(b) === "Down") - Number(state(a) === "Down"));
  const real = items.filter((i) => !stale && ["Down", "Slow"].includes(i.state));
  const up = items.filter((i) => state(i) === "Up").length;
  const open = d.incidents.filter((i) => !i.end), started = d.incidents.filter((i) => i.start > now - hours * 3600);
  const lead = issues.find((i) => real.includes(i)) || issues[0];
  const event = lead && open.find((i) => i.name === lead.name), preview = !!lead && lead.name === sim && !real.includes(lead);
  const recovered = d.incidents.find((i) => i.end && now - i.end < 90 && items.find((s) => s.name === i.name)?.state === "Up");
  const mood = lead ? (state(lead) === "Down" ? "down" : "slow") : stale || up < items.length ? "unknown" : "up";
  const rangeName = RANGES.find(([h]) => h === hours)![1].toLowerCase();
  const reading = (i: Service) => (state(i) === "Down" ? "Down" : stale ? "No data" : ms(i.ms));

  const headline = lead
    ? issues.length > 1 ? `${issues.length} services need attention` : `${lead.name} is ${state(lead) === "Down" ? "down" : "slow"}`
    : isError ? "Monitor disconnected"
    : stale ? "Waiting for a fresh check"
    : up < items.length ? (up ? `${items.length - up} services can’t be confirmed` : "This device looks offline")
    : recovered ? `${recovered.name} is reachable again`
    : `All ${items.length} services are reachable`;
  const subline = lead
    ? preview ? "This is a simulation. Real checks continue in the background."
      : `${lead.detail}. ${event ? `Open for ${lasted(now - event.start)}.` : "One more failed check opens an incident."}`
    : isError ? "Showing the last readings received. Reconnecting automatically."
    : stale ? "Checks run every minute while the monitor is running."
    : `Checked from this device ${lasted(now - last)} ago. Problems after sign-in won’t show here.`;

  const range = (
    <label className="pick">
      <span className="sr">Time range</span>
      <select value={hours} onChange={(e) => { setHours(+e.target.value); store.set("range", e.target.value); setScrub(null); }}>
        {RANGES.map(([h, n]) => <option key={h} value={h}>{n}</option>)}
      </select>
    </label>
  );
  const hover = (name: string) => ({
    onPointerEnter: () => setFocus(name), onPointerLeave: () => setFocus(""), onFocus: () => setFocus(name), onBlur: () => setFocus(""),
  });
  const incidents = (list: Incident[], none: ReactNode) =>
    list.length ? (
      <ul className="incidents">
        {list.map((i) => (
          <li key={i.id} data-state={i.end ? "Closed" : i.state} onPointerEnter={() => setFocus(i.name)} onPointerLeave={() => setFocus("")}>
            <AppIcon name={i.name} />
            <div>
              <b>{i.name} {i.end ? `was ${i.state.toLowerCase()}` : `is ${i.state.toLowerCase()}`}</b>
              <p>{when(i.start)}. {i.end ? `Lasted ${lasted(i.end - i.start)}.` : `Ongoing for ${lasted(now - i.start)}.`} {i.detail}</p>
            </div>
            <button type="button" className="text" onClick={() => { setReview(i); show("Replay"); }}>Replay<span className="sr"> {i.name} checks</span></button>
          </li>
        ))}
      </ul>
    ) : <p className="quiet">{none}</p>;

  // Readings at the scrubbed moment, or live
  const depth = Math.max(1, ...history.map((h) => h.length)), moment = scrub == null ? null : history[0]?.[scrub];
  const momentText = !moment ? "Live" : moment.until ? `Off for ${lasted(moment.until - moment.t)}` : when(moment.t);
  const scrubbed = (i: number) => {
    const m = scrub == null ? null : history[i][scrub];
    return !m || m.state === "Gap" ? "No data" : m.state === "Down" ? "Down" : ms(m.ms);
  };

  const uptime = mean(items.flatMap((i) => (i.uptime == null ? [] : [i.uptime])));
  const typical = stale ? null : mean(items.flatMap((i) => (i.ms == null ? [] : [i.ms])));
  const reports = d.lastReports || {};
  const agents = Object.fromEntries(Object.entries(d.regions).filter(([n]) => !isError && (!reports[n] || now - reports[n] < 150)));
  const agent = agents[region], place = readings[region], here = items.find((i) => i.name === target)!;
  const peak = Math.max(1, ...Object.values(readings).map((r) => r.ms ?? 0));
  const reachable = Object.values(readings).filter((r) => codeState(r.code) === "Up").length;
  const selected = items.find((i) => i.name === tracked);
  const settings = d.settings;

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), n = (k: string) => Number(f.get(k));
    if (await post("settings", { ...settings, threshold: n("threshold"), cooldown: n("cooldown"), quietStart: n("quietStart"), quietEnd: n("quietEnd"), native: f.has("native") })) show("");
  };
  const simulate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (await post("simulate?" + new URLSearchParams(new FormData(e.currentTarget) as any))) nav("Overview");
  };

  return (
    <div className="app" data-mood={mood} data-page={page} data-wide={wide || undefined} data-tracked={tracked || undefined}>
      <Stage
        page={page} names={items.map((i) => i.name)} ticks={ticks} states={states} readings={items.map(reading)} beams={beams}
        region={region} focus={focus} follow={tracked} scrub={scrub} light={light} round={last}
        onFocus={setFocus} onOpen={track} onRegion={setRegion}
      />
      <header>
        <button type="button" className="brand" onClick={() => nav("Overview")}>
          <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" aria-hidden="true">
            <circle cx="15" cy="15" r="5.5" fill="currentColor" stroke="none" />
            <ellipse cx="15" cy="15" rx="13.5" ry="5" strokeWidth="2" transform="rotate(-24 15 15)" />
          </svg>
          <span>Outage Sentinel</span>
        </button>
        <nav aria-label="Pages">
          {PAGES.map((p) => (
            <button type="button" key={p} aria-current={page === p ? "page" : undefined} onClick={() => nav(p)}>
              {p}{p === "Incidents" && open.length > 0 && <em>{open.length}<span className="sr"> open</span></em>}
            </button>
          ))}
        </nav>
        <div className="tools">
          <button type="button" title={light ? "Dark theme" : "Light theme"} aria-label={light ? "Dark theme" : "Light theme"} onClick={() => { setLight(!light); store.set("sentinelTheme", light ? "dark" : "light"); }}>{light ? <Moon /> : <Sun />}</button>
          <button type="button" title={wide ? "Exit full screen" : "Full screen"} aria-label={wide ? "Exit full screen" : "Full screen"} onClick={toggleWide}>{wide ? <CornersIn /> : <CornersOut />}</button>
          <button type="button" title="Settings" aria-label="Settings" onClick={() => show("Settings")}><Gear /></button>
        </div>
      </header>

      <section className="status" aria-label="Current status">
        <h1 aria-live="polite">{headline}</h1>
        <p className="sub">{subline}</p>
        <div className="actions">
          <button type="button" className="solid" disabled={busy} onClick={() => post("check")}>{busy ? "Checking" : "Check now"}</button>
          {sim ? <button type="button" className="line" onClick={() => post("simulate")}>End simulation</button>
            : lead ? <button type="button" className="line" onClick={() => track(lead.name)}>See details</button>
            : <button type="button" className="line" onClick={() => show("Simulation")}>Simulate outage</button>}
          {lead && !sim && <button type="button" className="line" onClick={() => { setTarget(lead.name); nav("Regions"); }}>Check other countries</button>}
        </div>
        {error && !modal && <p role="alert">{error}</p>}
      </section>

      <dl className="figures">
        <div><dt>Services reachable</dt><dd>{up}<small> of {items.length}</small></dd></div>
        <div><dt>Average response</dt><dd>{typical == null ? "No data" : <>{Math.round(typical).toLocaleString()}<small> ms</small></>}</dd></div>
        <div><dt>Uptime while monitored</dt><dd>{uptime == null ? "No data" : <>{Number(uptime.toFixed(2))}<small>%</small></>}</dd></div>
      </dl>

      {(page === "Analytics" || page === "Incidents") && (
        <div className="scrubber">
          <span>{momentText}</span>
          <input
            type="range" aria-label="Look back through checks" aria-valuetext={momentText}
            min="0" max={depth - 1} value={depth - 1 - (scrub ?? 0)}
            onChange={(e) => { const s = depth - 1 - Number(e.target.value); setScrub(s ? s : null); }}
          />
          <button type="button" className="text" disabled={scrub == null} onClick={() => setScrub(null)}>Go live</button>
        </div>
      )}

      <aside className="panel" key={page + (tracked && "service")} ref={panel} aria-label={tracked || page}>
        {selected && (
              <>
                <button type="button" className="back" ref={arrive} onClick={leave}><ArrowLeft />{origin === "Overview" ? "All services" : origin}</button>
                <div className="hop" role="group" aria-label="Switch satellite">
                  {items.map((i) => <button type="button" key={i.name} title={i.name} aria-label={i.name} aria-pressed={i.name === tracked} data-state={state(i)} onClick={() => track(i.name)}><AppIcon name={i.name} /></button>)}
                </div>
                <h2 className="name"><AppIcon name={tracked} />{tracked}</h2>
                <p className="verdict" data-state={state(selected)}>
                  <b>{WORD[state(selected)]}</b> {selected.name === sim ? "in a simulation. The readings below are real." : selected.detail}
                </p>
                {range}
                <Chart series={selected.series} threshold={settings.threshold} />
                <dl className="stats">
                  <div><dt>Average</dt><dd>{ms(selected.avg)}</dd></div>
                  <div><dt>P95</dt><dd>{ms(selected.p95)}</dd></div>
                  <div><dt>P99</dt><dd>{ms(selected.p99)}</dd></div>
                  <div><dt>Uptime</dt><dd>{pct(selected.uptime)}</dd></div>
                </dl>
                {sim && <button type="button" className="line" onClick={() => post("simulate")}>End simulation</button>}
                <label className="switch">
                  Alerts for {selected.name}
                  <input type="checkbox" checked={!settings.muted.includes(tracked)} onChange={(e) => post("settings", { ...settings, muted: e.target.checked ? settings.muted.filter((n) => n !== tracked) : [...settings.muted, tracked] })} />
                </label>
                <div className="actions">
                  <a className="solid" href={selected.url} target="_blank" rel="noreferrer">Open {selected.name}</a>
                  <button type="button" className="line" disabled={busy} onClick={() => post("check")}>{busy ? "Checking" : "Check now"}</button>
                  <button type="button" className="line" onClick={() => { setTarget(selected.name); nav("Regions"); }}>Check other countries</button>
                </div>
                <h3>Recent incidents</h3>
                {incidents(d.incidents.filter((i) => i.name === tracked).slice(0, 3), "None recorded.")}
              </>
            )}
        {page === "Overview" && !tracked && (
          <>
            <div className="head"><h2>Services</h2>{range}</div>
            <ul className="services">
              {[...items].sort((a, b) => Number(issues.includes(b)) - Number(issues.includes(a))).map((i) => (
                <li key={i.name}>
                  <button type="button" data-state={state(i)} data-on={focus === i.name || undefined} style={{ "--c": COLORS[i.name] } as React.CSSProperties} data-row={i.name} {...hover(i.name)} onClick={() => track(i.name)}>
                    <AppIcon name={i.name} /><b>{i.name}</b><Spark item={i} /><span>{reading(i)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="quiet key">Each satellite is a service, trailed by its latest checks. Taller ticks are slower, and flat, dim ones mark times the monitor was off. A service that goes down falls to Earth, then returns to orbit when it recovers.</p>
          </>
        )}
        {page === "Analytics" && (
          <>
            <div className="head"><h2>Response times</h2>{range}</div>
            <table>
              <thead><tr><th>Service</th><th>{scrub == null ? "Now" : clock(moment?.t ?? now)}</th><th>Average</th><th><abbr title="95 of 100 checks were faster than this">P95</abbr></th><th><abbr title="99 of 100 checks were faster than this">P99</abbr></th><th>Uptime</th></tr></thead>
              {items.map((i, n) => (
                <tbody key={i.name} data-state={state(i)} data-on={focus === i.name || undefined} style={{ "--c": COLORS[i.name] } as React.CSSProperties} onPointerEnter={() => setFocus(i.name)} onPointerLeave={() => setFocus("")}>
                  <tr>
                    <th scope="row"><button type="button" data-row={i.name} onFocus={() => setFocus(i.name)} onBlur={() => setFocus("")} onClick={() => track(i.name)}><i className="swatch" />{i.name}</button></th>
                    <td>{(scrub == null ? reading(i) : scrubbed(n)).replace(" ms", "").replace("No data", "–")}</td>
                    <td>{i.avg?.toLocaleString() ?? "–"}</td><td>{i.p95?.toLocaleString() ?? "–"}</td><td>{i.p99?.toLocaleString() ?? "–"}</td>
                    <td>{i.uptime == null ? "–" : pct(i.uptime)}</td>
                  </tr>
                  <tr className="strip"><td colSpan={6}><Heat item={i} /></td></tr>
                </tbody>
              ))}
            </table>
            <p className="quiet key">Times are in milliseconds. Strips run from oldest to newest and show the worst check in each period; dim means no checks.</p>
          </>
        )}
        {page === "Regions" && (
          <>
            <div className="head">
              <h2>From eight countries</h2>
              <label className="pick"><span className="sr">Service to check</span><select value={target} onChange={(e) => setTarget(e.target.value)}>{items.map((i) => <option key={i.name}>{i.name}</option>)}</select></label>
            </div>
            <p className="quiet" role="status">
              {network.isError ? network.error.message : !sample || expired ? `Asking public probes to open ${target}. This takes a few seconds.` : `${reachable} of ${Object.keys(readings).length} reached ${target} ${lasted(age)} ago.`}
            </p>
            <ul className="countries">
              {Object.keys(PLACES).map((n) => {
                const r = readings[n];
                return (
                  <li key={n}>
                    <button type="button" aria-pressed={region === n} data-state={r ? codeState(r.code) : "Unknown"} onClick={() => setRegion(n)}>
                      <b>{n}</b><small>{r?.city || (network.isFetching ? "Checking" : "No reading")}</small>
                      <span className="bar"><i style={{ width: ((r?.ms ?? 0) / peak) * 100 + "%" }} /></span>
                      <span>{r ? (r.code ? ms(r.ms) : "No response") : ""}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <dl className="versus">
              <div><dt>{place?.city || region}</dt><dd>{ms(place?.ms)}</dd><dd>{place ? codeText(place.code) : "No reading yet"}</dd></div>
              <div><dt>This device</dt><dd>{stale ? "No data" : ms(here.ms)}</dd><dd>{stale ? "Waiting for a check" : here.detail}</dd></div>
            </dl>
            <p className="quiet">
              Each country is one public check, so a single failure doesn’t prove a country-wide outage. {sample && <a href={"https://api.globalping.io/v1/measurements/" + encodeURIComponent(sample.id)} target="_blank" rel="noreferrer">See the Globalping record</a>}
            </p>
            <details open={!!agent || undefined}>
              <summary>Private agents, {Object.keys(agents).length} reporting</summary>
              {agent ? (
                <ul className="agents">{items.map((i) => { const v = agent[i.name]; return <li key={i.name}><span>{i.name}</span><span>{v?.code ? ms(v.ms) : "No response"}</span></li>; })}</ul>
              ) : <p className="quiet">{reports[region] ? `The ${region} agent last reported ${when(reports[region])}.` : `No agent in ${region}. The README explains how to add one.`}</p>}
            </details>
            <details>
              <summary>Your Microsoft tenant</summary>
              {d.tenant ? d.tenant.map((t) => <p key={t}>{t}</p>) : <p className="quiet">Add a Microsoft Graph token to .env to see official service health here.</p>}
            </details>
          </>
        )}
        {page === "Incidents" && (
          <>
            <div className="head"><h2>Incidents</h2>{range}</div>
            {sim && <p className="quiet">The {sim} simulation isn’t recorded as an incident.</p>}
            {incidents([...open, ...started.filter((i) => i.end)], `Nothing in the ${rangeName}. An incident opens when a service fails two checks in a row.`)}
            {d.incidents.length > 0 && <a className="line" href="/api/incidents.csv">Export all as CSV</a>}
          </>
        )}
      </aside>

      <Dialog.Root open={!!modal} onOpenChange={(o) => { if (!o) { show(""); warn(""); } }}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog" aria-describedby={undefined}>
            <div className="head">
              <Dialog.Title>{modal === "Replay" ? `${review?.name} incident` : modal === "Simulation" ? "Simulate outage" : modal}</Dialog.Title>
              <Dialog.Close aria-label="Close"><X /></Dialog.Close>
            </div>
            {error && <p role="alert">{error}</p>}
            {modal === "Replay" && review && <Replay incident={d.incidents.find((i) => i.id === review.id) || review} names={items.map((i) => i.name)} />}
            {modal === "Simulation" && (
              <form onSubmit={simulate}>
                <p className="quiet">See how a failure looks. Real checks, history and alerts carry on as normal.</p>
                <label className="field">Service<select name="name">{items.map((i) => <option key={i.name}>{i.name}</option>)}</select></label>
                <label className="field">Status<select name="state"><option>Down</option><option>Slow</option></select></label>
                <div className="actions"><button className="solid" disabled={busy}>Start simulation</button></div>
              </form>
            )}
            {modal === "Settings" && (
              <form onSubmit={save}>
                <label className="field">Slow after (ms)<input name="threshold" type="number" required min="100" max="60000" defaultValue={settings.threshold} /></label>
                <label className="field">Minutes between repeat alerts<input name="cooldown" type="number" required min="0" max="1440" defaultValue={settings.cooldown} /></label>
                <label className="field">Quiet hours start (0–23)<input name="quietStart" type="number" required min="0" max="23" defaultValue={settings.quietStart} /></label>
                <label className="field">Quiet hours end (0–23)<input name="quietEnd" type="number" required min="0" max="23" defaultValue={settings.quietEnd} /></label>
                <p className="quiet">Use the same hour twice to turn quiet hours off.</p>
                <label className="switch">Mac notifications<input type="checkbox" name="native" defaultChecked={settings.native} /></label>
                <label className="switch">
                  Browser notifications
                  <input
                    type="checkbox" checked={browser}
                    onChange={async () => {
                      if (!browser && (!("Notification" in window) || (await Notification.requestPermission()) !== "granted")) return warn("Your browser is blocking notifications for this page.");
                      store.set("alerts", browser ? "no" : "yes");
                      setBrowser(!browser);
                    }}
                  />
                </label>
                <div className="actions"><button className="solid" disabled={busy}>Save settings</button></div>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
