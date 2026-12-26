import { useEffect, useRef, useState } from "react";
import { PLACES, World, type Beam, type Page, type Tick } from "./world";
import { AppIcon } from "./Icons";

type Props = {
  page: Page;
  names: string[];
  ticks: Tick[][];
  states: string[];
  readings: string[];
  beams: Record<string, Beam>;
  region: string;
  focus: string;
  follow: string;
  scrub: number | null;
  light: boolean;
  round: number;
  onFocus: (name: string) => void;
  onOpen: (name: string) => void;
  onRegion: (name: string) => void;
};
export default function Stage(s: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null), pins = useRef<HTMLDivElement>(null);
  const [world, setWorld] = useState<World | null>(null);
  useEffect(() => {
    let w: World;
    try {
      w = new World(canvas.current!, stage.current!, pins.current!);
    } catch (e) {
      // No WebGL: the panels carry the same readings, so lay them out without the scene
      console.warn("3D view unavailable.", e);
      document.documentElement.dataset.flat = "";
      return;
    }
    setWorld(w);
    return () => { w.dispose(); setWorld(null); };
  }, []);
  useEffect(() => world?.setTheme(s.light), [world, s.light]);
  useEffect(() => world?.setPage(s.page), [world, s.page]);
  useEffect(() => world?.setRegion(s.region), [world, s.region]);
  useEffect(() => world?.setRings(s.names, s.ticks, s.states), [world, s.ticks, s.states.join()]);
  useEffect(() => world?.setBeams(s.beams), [world, s.beams, s.light]);
  useEffect(() => world?.setFocus(s.focus), [world, s.focus]);
  useEffect(() => world?.setFollow(s.follow), [world, s.follow]);
  useEffect(() => world?.setScrub(s.scrub), [world, s.scrub]);
  const seen = useRef(0);
  useEffect(() => {
    if (seen.current && s.round > seen.current) world?.sweep();
    seen.current = s.round;
  }, [world, s.round]);
  return (
    <>
      <canvas ref={canvas} className="world" aria-hidden="true" data-ready={world ? "" : undefined} />
      <div className="stage" ref={stage} data-page={s.page} data-following={s.follow || undefined}>
        {/* The panels list the same services and countries, so keyboards skip these */}
        <div className="pins" ref={pins} aria-hidden="true">
          {s.page === "Regions"
            ? Object.keys(PLACES).map((n) => (
                <button key={n} tabIndex={-1} data-place={n} data-on={s.region === n || undefined} onClick={() => s.onRegion(n)}>
                  <span>{n}</span>
                </button>
              ))
            : s.names.map((n, i) => (
                <button
                  key={n}
                  tabIndex={-1}
                  data-service={n}
                  data-state={s.states[i]}
                  data-followed={s.follow === n || undefined}
                  data-on={s.focus === n || undefined}
                  onPointerEnter={() => s.onFocus(n)}
                  onPointerLeave={() => s.onFocus("")}
                  onClick={() => s.onOpen(n)}
                >
                  <span>
                    <AppIcon name={n} />
                    <b>{n}</b>
                    <i>{s.readings[i]}</i>
                  </span>
                </button>
              ))}
        </div>
      </div>
    </>
  );
}
