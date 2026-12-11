"use client";
// Caught per day, stacked: kept safe (blue, at the baseline) and sent anyway
// (orange, on top). Thin bars with a 2px gap between segments, a rounded data
// end only at the top, a recessive grid, a legend, a hover tooltip per day,
// and a table view, following the dataviz method. The light orange sits under
// 3:1 contrast on white, which is why the legend, tooltip and table always
// carry the numbers too.
import { useId, useState } from "react";

export type Day = { day: string; kept_safe: number; sent_anyway: number };

const H = 200;
const PAD = { top: 8, right: 8, bottom: 24, left: 32 };
const GAP = 2;

function niceMax(v: number) {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => v / s <= 4) ?? 10 * pow;
  return Math.ceil(v / step) * step;
}

/** A bar with only its top corners rounded (the data end); the bottom sits square on the baseline. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

// A fixed locale, so the server and the browser print the same text (otherwise React reports a hydration mismatch).
const fmtDay = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });

export function DailyChart({ data }: { data: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  const W = Math.max(320, data.length * 22 + PAD.left + PAD.right);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const max = niceMax(Math.max(0, ...data.map((d) => d.kept_safe + d.sent_anyway)));
  const slot = innerW / data.length;
  const barW = Math.max(4, Math.min(28, slot * 0.6));
  const y = (v: number) => (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const labelEvery = data.length > 14 ? 7 : 1;
  const totals = data.reduce((a, d) => ({ safe: a.safe + d.kept_safe, risk: a.risk + d.sent_anyway }), { safe: 0, risk: 0 });
  const h = hover === null ? null : data[hover];

  return (
    <figure aria-labelledby={titleId}>
      <figcaption id={titleId} className="sr-only">
        Sensitive data caught per day: kept safe and sent anyway.
      </figcaption>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-2">
          <span className="size-2.5 rounded-sm bg-safe" aria-hidden="true" />
          Kept safe <b className="tabular-nums">{totals.safe}</b>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="size-2.5 rounded-sm bg-risk" aria-hidden="true" />
          Sent anyway <b className="tabular-nums">{totals.risk}</b>
        </span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Bar chart over ${data.length} days`} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + innerH - y(t)} y2={PAD.top + innerH - y(t)} stroke="var(--chart-grid)" strokeWidth="1" />
              <text x={PAD.left - 6} y={PAD.top + innerH - y(t)} dy="0.32em" textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums dark:fill-zinc-400">
                {t}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            const x = cx - barW / 2;
            const base = PAD.top + innerH;
            const safeH = y(d.kept_safe);
            const riskH = y(d.sent_anyway);
            const both = d.kept_safe > 0 && d.sent_anyway > 0;
            const dim = hover !== null && hover !== i;
            return (
              <g key={d.day} opacity={dim ? 0.45 : 1}>
                {d.kept_safe > 0 &&
                  (d.sent_anyway > 0 ? (
                    <rect x={x} y={base - safeH} width={barW} height={safeH} fill="var(--series-safe)" />
                  ) : (
                    <path d={topRounded(x, base - safeH, barW, safeH, 4)} fill="var(--series-safe)" />
                  ))}
                {d.sent_anyway > 0 && (
                  // The 2px surface gap is taken from the top segment, so the bar's total height stays true to the value.
                  <path d={topRounded(x, base - safeH - riskH, barW, Math.max(1, riskH - (both ? GAP : 0)), 4)} fill="var(--series-risk)" />
                )}
                {(i % labelEvery === 0 && data.length - 1 - i >= labelEvery / 2) || i === data.length - 1 ? (
                  <text x={cx} y={H - 6} textAnchor="middle" className="fill-zinc-500 text-[10px] dark:fill-zinc-400">
                    {fmtDay(d.day, data.length > 14 ? { day: "numeric", month: "short" } : { weekday: "short" })}
                  </text>
                ) : null}
                {/* Hit target: the whole column, wider than the bar. */}
                <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
          <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + innerH} y2={PAD.top + innerH} stroke="currentColor" strokeOpacity="0.25" />
        </svg>
        {h && hover !== null ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 min-w-36 -translate-x-1/2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
            style={{ left: `${((PAD.left + slot * hover + slot / 2) / W) * 100}%` }}
          >
            <p className="mb-1 font-semibold">{fmtDay(h.day, { weekday: "short", day: "numeric", month: "short" })}</p>
            <p className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-sm bg-safe" aria-hidden="true" />
                Kept safe
              </span>
              <b className="tabular-nums">{h.kept_safe}</b>
            </p>
            <p className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-sm bg-risk" aria-hidden="true" />
                Sent anyway
              </span>
              <b className="tabular-nums">{h.sent_anyway}</b>
            </p>
          </div>
        ) : null}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">Show as a table</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <thead className="text-xs text-zinc-500 dark:text-zinc-400">
            <tr>
              <th className="py-1 font-medium">Day</th>
              <th className="py-1 font-medium">Kept safe</th>
              <th className="py-1 font-medium">Sent anyway</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.day} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-1">{fmtDay(d.day, { weekday: "short", day: "numeric", month: "short" })}</td>
                <td className="py-1">{d.kept_safe}</td>
                <td className="py-1">{d.sent_anyway}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
