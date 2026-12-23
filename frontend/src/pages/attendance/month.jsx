import { useApi } from "../../api/useApi.js";
import { DashboardSkeleton, KpiCard, LoadError, Pill } from "../../components/cards.jsx";
import { IconButton } from "../../components/forms.jsx";
import { formatMonth, formatNumber, formatOfficeTime, parseDay, plural, toDay } from "../../lib/format.js";
import { locale, ltr, t, tx } from "../../i18n/index.js";

// What each day status is called and how it is coloured. The label is always shown with the colour.
export const DAY = {
  present: { label: "Present", tone: "teal", dot: "bg-primary-container" },
  late: { label: "Late", tone: "amber", dot: "bg-warn" },
  half_day: { label: "Half day", tone: "amber", dot: "bg-tertiary" },
  missing_checkout: { label: "No check-out", tone: "red", dot: "bg-missing" },
  absent: { label: "Absent", tone: "red", dot: "bg-absent" },
  on_leave: { label: "On leave", tone: "purple", dot: "bg-secondary" },
  not_checked_in: { label: "Not checked in", tone: "blue", dot: "bg-outline-variant" },
  holiday: { label: "Holiday", tone: "blue" },
  weekend: { label: "Weekend", tone: "blue" },
  upcoming: { label: "Upcoming", tone: "blue" },
};

export function DayPills({ entry }) {
  const day = DAY[entry.status];
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Pill tone={day.tone}>{day.label}</Pill>
      {entry.is_late && entry.status !== "late" && <Pill tone="amber">Late</Pill>}
    </span>
  );
}

export const thisMonth = () => toDay(new Date()).slice(0, 7);
const shift = (month, by) => {
  const d = parseDay(`${month}-01`);
  return toDay(new Date(d.getFullYear(), d.getMonth() + by, 1)).slice(0, 7);
};

// One month of one person: totals and a calendar. `path` is /attendance/me or /attendance/employees/{id}.
export function MonthView({ path, month, onMonth, onDay }) {
  const { data, error, loading, reload } = useApi(`${path}?month=${month}`);
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <DashboardSkeleton />;

  const { counts, late_count: late, total_hours: hours } = data.summary;
  const n = (key) => counts[key] ?? 0;
  const worked = n("present") + n("late") + n("half_day") + n("missing_checkout");

  return (
    <div className={`space-y-space-lg transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
      <div className="grid grid-cols-2 gap-space-md xl:grid-cols-4 xl:gap-space-lg">
        <KpiCard label="Days worked" icon="co_present" value={formatNumber(worked)} note={t("{half}, {n} without check-out", { half: plural(n("half_day"), "half day"), n: n("missing_checkout") })} />
        <KpiCard label="Late arrivals" icon="schedule" tone="amber" value={formatNumber(late)} note="After the grace time" />
        <KpiCard label="Absent" icon="event_busy" tone={n("absent") ? "red" : "blue"} value={formatNumber(n("absent"))} note={t("{days} on leave", { days: plural(n("on_leave"), "day") })} />
        <KpiCard label="Hours worked" icon="history" tone="purple" value={Number(hours.toFixed(1))} note="Days with a check-out" />
      </div>

      <section className="rounded-xl bg-surface-container-lowest p-space-sm shadow-card sm:p-space-lg">
        <div className="mb-space-md flex items-center justify-between gap-space-sm px-space-sm sm:px-0">
          <h2 className="text-title-md text-on-surface">{formatMonth(data.month)}</h2>
          <div className="flex items-center">
            <IconButton icon="chevron_left" label="Previous month" onClick={() => onMonth(shift(month, -1))} />
            {month !== thisMonth() && <button type="button" onClick={() => onMonth(thisMonth())} className="rounded-lg px-2 py-1 text-title-sm text-primary hover:bg-surface-container-low">{t("This month")}</button>}
            <IconButton icon="chevron_right" label="Next month" onClick={() => onMonth(shift(month, 1))} />
          </div>
        </div>
        <Calendar month={data.month} days={data.days} onDay={onDay} />
      </section>
    </div>
  );
}

function Calendar({ month, days, onDay }) {
  const entries = Object.fromEntries(days.map((d) => [d.date, d]));
  const first = parseDay(`${month}-01`);
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const dates = Array.from({ length }, (_, i) => toDay(new Date(first.getFullYear(), first.getMonth(), i + 1)));
  const today = toDay(new Date());

  return (
    <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
      {[1, 2, 3, 4, 5, 6, 7].map((n) => new Date(2024, 0, n).toLocaleDateString(locale(), { weekday: "short" })).map((d) => (
        <span key={d} aria-hidden="true" className="py-1 text-center text-label-sm uppercase text-on-surface-variant">{d}</span>
      ))}
      {dates.map((date, i) => {
        const entry = entries[date]; // nothing before the joining date or after the exit date
        const day = entry && DAY[entry.status];
        const off = !entry || !day.dot; // weekend, holiday, upcoming
        const long = parseDay(date).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
        return (
          <button key={date} type="button" disabled={!entry || entry.status === "upcoming"} onClick={() => onDay(entry)}
            aria-label={`${long}: ${t(day ? day.label : "not employed")}`}
            style={i === 0 ? { gridColumnStart: ((first.getDay() + 6) % 7) + 1 } : undefined}
            className={`flex min-h-14 min-w-0 flex-col rounded-lg p-1.5 text-start transition-colors enabled:hover:bg-surface-container-high sm:min-h-20 sm:p-2 ${off ? "bg-surface" : "bg-surface-container-low"} ${date === today ? "ring-2 ring-primary" : ""}`}>
            <span className={`tabular text-label-md ${off ? "text-outline" : "text-on-surface"}`}>{i + 1}</span>
            {day && entry.status !== "upcoming" && (
              <span className="mt-auto min-w-0">
                {day.dot && <span className={`block h-2 w-2 rounded-full sm:hidden ${day.dot}`} />}
                <span className="hidden items-center gap-1 text-body-sm text-on-surface-variant sm:flex">
                  {day.dot && <span className={`h-2 w-2 shrink-0 rounded-full ${day.dot}`} />}
                  <span className="truncate">{t(day.label)}</span>
                </span>
                {entry.check_in && (
                  <span className="tabular hidden truncate text-[10px] leading-4 text-on-surface-variant xl:block">
                    {ltr(`${formatOfficeTime(entry.check_in)}${entry.check_out ? ` – ${formatOfficeTime(entry.check_out)}` : ""}`)}
                  </span>
                )}
              </span>
            )}
          </button>
        );
      })}
      <ul className="col-span-7 mt-space-sm flex flex-wrap gap-x-space-md gap-y-1 px-1 text-body-sm text-on-surface-variant sm:hidden">
        {[...new Set(days.map((d) => d.status))].filter((s) => DAY[s].dot).map((s) => (
          <li key={s} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${DAY[s].dot}`} />{t(DAY[s].label)}</li>
        ))}
      </ul>
    </div>
  );
}

const SOURCE = { web: "Web app", camera: "Camera", correction: "Approved correction" };

export const dayFacts = (entry) => [
  ["Status", <DayPills key="s" entry={entry} />],
  ["Check in", formatOfficeTime(entry.check_in)],
  ["Check out", formatOfficeTime(entry.check_out)],
  entry.worked_hours !== null && ["Hours", Number(entry.worked_hours.toFixed(2))],
  entry.source && ["Recorded by", tx(SOURCE[entry.source] ?? entry.source)],
];
