import { useState } from "react";
import { lasted, ms, when, type Sample } from "./data";

/** Response times for one service, with failures marked and readings on hover. */
export default function Chart({ series, threshold }: { series: Sample[]; threshold: number }) {
  const [at, point] = useState<number | null>(null);
  if (series.length < 2) return <p className="quiet">The chart appears after two checks in this range.</p>;
  const W = 600, H = 170, top = Math.max(...series.map((s) => s[1] ?? 0), 100) * 1.12;
  const x = (i: number) => (i / (series.length - 1)) * W, y = (v: number) => H - (v / top) * H;
  let line = "", pen = false;
  series.forEach(([, v], i) => {
    if (v == null) return void (pen = false);
    line += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    pen = true;
  });
  const now = series[at ?? series.length - 1];
  return (
    <figure className="chart">
      <figcaption>
        <b>{now[2] === "Gap" ? "Not monitoring" : now[2] === "Down" ? "Down" : ms(now[1])}</b>{" "}
        {now[2] === "Gap" ? `for ${lasted(now[3]! - now[0])} from ${when(now[0])}` : when(now[0])}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Response times from ${when(series[0][0])} to ${when(series.at(-1)![0])}`}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          point(Math.max(0, Math.min(series.length - 1, Math.round(((e.clientX - b.left) / b.width) * (series.length - 1)))));
        }}
        onPointerLeave={() => point(null)}
      >
        {threshold < top && <line className="limit" x1="0" x2={W} y1={y(threshold)} y2={y(threshold)} />}
        {series.map((s, i) => s[2] === "Down" && <rect key={i} className="fail" x={x(i) - 1.5} width="3" y="0" height={H} />)}
        {series.map((s, i) => s[2] === "Gap" && <rect key={i} className="gap" x={x(i - 1)} width={x(2)} y="0" height={H} />)}
        <path d={line} />
        {at != null && <line className="cursor" x1={x(at)} x2={x(at)} y1="0" y2={H} />}
      </svg>
      <div className="ends">
        <span>{when(series[0][0])}</span>
        <span>{when(series.at(-1)![0])}</span>
      </div>
    </figure>
  );
}
