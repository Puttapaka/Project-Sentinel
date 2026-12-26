import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ms, when, type Incident } from "./data";

type Frame = { t: number; samples: Record<string, { state: string; ms: number | null; detail: string }> };
/** Every service against every recorded check, so a failure's spread is visible at once. */
export default function Replay({ incident, names }: { incident: Incident; names: string[] }) {
  const [index, seek] = useState(0), [playing, play] = useState(false), [service, select] = useState(incident.name);
  const { data, isError } = useQuery<Frame[]>({
    queryKey: ["replay", incident.id, incident.end],
    queryFn: async () => {
      const res = await fetch(`/api/incidents/${incident.id}/checks`);
      if (!res.ok) throw Error();
      return res.json();
    },
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (!playing || !data) return;
    if (index >= data.length - 1) return play(false);
    const timer = setTimeout(() => seek(index + 1), 650);
    return () => clearTimeout(timer);
  }, [index, playing, data]);
  if (!data) return <p className="quiet">{isError ? "The recorded checks didn’t load. Close this and try again." : "Loading checks"}</p>;
  if (!data.length) return <p className="quiet">These checks are older than the 30-day history.</p>;
  const frame = data[Math.min(index, data.length - 1)], now = frame.samples[service];
  const phase = frame.t < incident.start ? "before the incident opened" : incident.end && frame.t >= incident.end ? "after it closed" : "during the incident";
  return (
    <div className="replay">
      <div className="matrix" style={{ "--n": data.length, "--at": index } as React.CSSProperties}>
        {names.map((n) => (
          <button key={n} type="button" aria-pressed={service === n} onClick={() => select(n)}>
            <span>{n}</span>
            <span className="cells">
              {data.map((f, i) => (
                <i key={f.t} className={f.samples[n]?.state || "None"} data-now={i === index || undefined} data-later={i > index || undefined} />
              ))}
            </span>
          </button>
        ))}
      </div>
      <p role="status">
        <b>
          {service}: {now ? (now.state === "Down" ? "Down" : now.ms != null ? ms(now.ms) : now.state) : "No check"}
        </b>
        <br />
        {when(frame.t)}, {phase}. {now?.detail}
      </p>
      <div className="transport">
        <button
          type="button"
          className="solid"
          disabled={data.length < 2}
          onClick={() => {
            if (index === data.length - 1) seek(0);
            play(!playing);
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <input aria-label="Recorded check" type="range" min="0" max={data.length - 1} value={index} onChange={(e) => { play(false); seek(+e.target.value); }} />
        <output>{index + 1} of {data.length}</output>
      </div>
    </div>
  );
}
