import { useState } from "react";
import { Icon } from "./ui.jsx";

// Small charts in plain HTML. Colours were checked for colour-blind separation on white:
// the stacked charts also carry a legend, a tooltip and a table, so colour is never the only cue.

const TIP = "pointer-events-none absolute bottom-full z-20 mb-2 hidden w-max max-w-[14rem] rounded-lg bg-inverse-surface px-3 py-2 text-left text-body-sm text-white shadow-flyout group-hover:block group-focus-visible:block";

// Horizontal bars, one colour: the length carries the value and the label names it.
// rows: [{ key, label, value, tip }]
export function BarList({ rows, format }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  return (
    <ul className="space-y-space-md">
      {rows.map((r) => (
        <li key={r.key} tabIndex={0} className="group relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
          <div className="mb-1.5 flex items-baseline justify-between gap-space-sm">
            <span className="truncate text-title-sm text-on-surface">{r.label}</span>
            <span className="tabular shrink-0 text-title-sm text-on-surface">{format(r.value)}</span>
          </div>
          <div className="h-2.5 rounded-r bg-surface-container">
            <div className="h-full rounded-r bg-primary-container" style={{ width: `${max ? (r.value / max) * 100 : 0}%` }} />
          </div>
          {r.tip && <span role="tooltip" className={`${TIP} left-0`}>{r.tip}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Legend({ series }) {
  return (
    <ul className="flex flex-wrap gap-x-space-md gap-y-1">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5 text-label-md text-on-surface-variant">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} /> {s.label}
        </li>
      ))}
    </ul>
  );
}

// One bar split into parts, for a whole of 100%.
export function SplitBar({ parts }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="space-y-space-sm">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded" aria-hidden="true">
        {shown.map((p) => <div key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
      </div>
      <ul className="flex flex-wrap gap-x-space-md gap-y-1">
        {shown.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5 text-label-md text-on-surface-variant">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
            {p.label} <span className="tabular text-on-surface">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Rounds the top of the axis up to a clean number that splits into whole-number halves
function niceMax(value) {
  if (value <= 2) return 2;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 1.2, 1.4, 1.6, 2, 3, 4, 5, 6, 8, 10].map((m) => Math.round(m * step)).find((n) => n >= value && n % 2 === 0) ?? 2 * step;
}

// Vertical columns, stacked when there is more than one series.
// points: [{ key, label, title, values: { [series.key]: number }, extra: [[name, text]] }]
export function Columns({ points, series, format = String, formatAxis = format, caption }) {
  const [asTable, setAsTable] = useState(false);
  const totals = points.map((p) => series.reduce((sum, s) => sum + p.values[s.key], 0));
  const max = niceMax(Math.max(...totals, 0));
  // Label at most 8 columns, or 4 on a phone, so names never collide
  const every = Math.max(1, Math.ceil(points.length / 8));
  const everyOnPhone = every * Math.max(1, Math.ceil(points.length / every / 4));

  return (
    <div className="flex flex-1 flex-col">
      <div className="mb-space-md flex items-start justify-between gap-space-sm">
        {series.length > 1 ? <Legend series={series} /> : <span />}
        <button type="button" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-label-md text-primary hover:bg-surface-container-low">
          <Icon name="table_rows" className="text-[16px]" /> {asTable ? "Show chart" : "Show table"}
        </button>
      </div>

      {asTable ? (
        <div className="max-h-60 overflow-auto">
          <table className="tabular w-full text-left text-body-md">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-surface-container-lowest text-label-md text-on-surface-variant">
              <tr><th className="py-2 pr-3">Period</th>{series.map((s) => <th key={s.key} className="px-2 py-2 text-right">{s.label}</th>)}</tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.key} className="border-t border-surface-container">
                  <td className="whitespace-nowrap py-2 pr-3">{p.title}</td>
                  {series.map((s) => <td key={s.key} className="px-2 py-2 text-right">{format(p.values[s.key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-2" role="group" aria-label={caption}>
          <div className="tabular flex h-48 flex-col justify-between text-right text-body-sm text-on-surface-variant" aria-hidden="true">
            {[max, max / 2, 0].map((t) => <span key={t} className="-my-2">{formatAxis(t)}</span>)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative h-48">
              {[0, 50, 100].map((top) => (
                <div key={top} className="absolute inset-x-0 border-t border-surface-container-high" style={{ top: `${top}%` }} />
              ))}
              <div className="absolute inset-0 flex">
                {points.map((p, i) => (
                  <div key={p.key} tabIndex={0} className="group relative flex h-full min-w-0 flex-1 items-end justify-center px-px outline-none focus-visible:bg-surface-container-low hover:bg-surface-container-low/70">
                    <div className="flex w-full max-w-6 flex-col-reverse gap-0.5 overflow-hidden rounded-t" style={{ height: `${(totals[i] / max) * 100}%` }}>
                      {series.filter((s) => p.values[s.key] > 0).map((s) => (
                        <div key={s.key} style={{ flexGrow: p.values[s.key], flexBasis: 0, background: s.color }} />
                      ))}
                    </div>
                    <div role="tooltip" className={`${TIP} ${i < points.length / 2 ? "left-0" : "right-0"}`} style={{ bottom: "auto", top: 0 }}>
                      <p className="mb-1 text-label-md">{p.title}</p>
                      {series.map((s) => (
                        <p key={s.key} className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                          {s.label}: <span className="tabular">{format(p.values[s.key])}</span>
                        </p>
                      ))}
                      {p.extra?.map(([name, text]) => <p key={name} className="text-outline-variant">{name}: {text}</p>)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-2 flex text-body-sm text-on-surface-variant" aria-hidden="true">
              {points.map((p, i) => (
                <span key={p.key} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
                  {i % every === 0 && <span className={i % everyOnPhone ? "max-sm:hidden" : ""}>{p.label}</span>}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
