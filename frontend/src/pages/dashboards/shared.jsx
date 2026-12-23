import { useState } from "react";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Empty, Pill, Select } from "../../components/cards.jsx";
import { Alert, Button, Icon } from "../../components/ui.jsx";
import { formatDay, timeAgo, toDay } from "../../lib/format.js";
import { t } from "../../i18n/index.js";

// ---------- filters: a period and a department ----------

const day = (y, m, d) => toDay(new Date(y, m, d)); // month 12 or day 0 roll over, as Date does

const PERIODS = {
  this_week: ["This week", (n) => [day(n.getFullYear(), n.getMonth(), n.getDate() - ((n.getDay() + 6) % 7)), toDay(n)]],
  this_month: ["This month", (n) => [day(n.getFullYear(), n.getMonth(), 1), toDay(n)]],
  last_month: ["Last month", (n) => [day(n.getFullYear(), n.getMonth() - 1, 1), day(n.getFullYear(), n.getMonth(), 0)]],
  this_year: ["This year", (n) => [day(n.getFullYear(), 0, 1), toDay(n)]],
  last_year: ["Last year", (n) => [day(n.getFullYear() - 1, 0, 1), day(n.getFullYear() - 1, 11, 31)]],
};

export function useFilters(initialPeriod) {
  const [period, setPeriod] = useState(initialPeriod);
  const [department, setDepartment] = useState("");
  const [from, to] = PERIODS[period][1](new Date());
  const query = `date_from=${from}&date_to=${to}${department ? `&department_id=${department}` : ""}`;
  const body = { date_from: from, date_to: to, department_id: department ? Number(department) : null };
  return { period, setPeriod, department, setDepartment, query, body, label: PERIODS[period][0] };
}

export function Filters({ filters, periods }) {
  const { data } = useApi("/departments?include_inactive=true");
  return (
    <>
      <Select label="Period" icon="calendar_month" value={filters.period} onChange={filters.setPeriod}
        options={periods.map((p) => ({ value: p, label: PERIODS[p][0] }))} />
      <Select label="Department" icon="domain" value={filters.department} onChange={filters.setDepartment}
        options={[{ value: "", label: "All departments" }, ...(data || []).map((d) => ({ value: String(d.id), label: d.name }))]} />
    </>
  );
}

// ---------- AI summary: only runs when asked, because requests are limited per hour ----------

export function AiSummary({ dashboard, filters }) {
  const [state, setState] = useState({ busy: false, result: null, error: "", query: "" });
  const stale = state.query !== filters.query; // never show a summary of other filters
  const result = stale ? null : state.result;
  const error = stale ? "" : state.error;

  async function run() {
    const query = filters.query;
    setState({ busy: true, result: null, error: "", query });
    try {
      const answer = await api("/ai/dashboard-summary", { method: "POST", body: { dashboard, ...filters.body } });
      setState({ busy: false, result: answer, error: "", query });
    } catch (err) {
      setState({ busy: false, result: null, error: err.message, query });
    }
  }

  return (
    <section className="rounded-xl border border-ai/25 bg-ai-tint p-space-lg shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex items-center gap-space-md">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ai text-white">
            <Icon name="auto_awesome" filled className="text-[22px]" />
          </span>
          <div>
            <h2 className="text-title-md text-on-surface">AI summary</h2>
            <p className="text-body-sm text-on-surface-variant">Key points from the numbers on this page.</p>
          </div>
        </div>
        <div className="flex items-center gap-space-sm">
          {result?.bullets.length > 0 && <Pill tone="purple">{result.label}</Pill>}
          <Button variant="ai" disabled={state.busy} onClick={run}>
            {state.busy ? "Summarizing…" : result ? "Summarize again" : "Summarize"}
          </Button>
        </div>
      </div>
      <div aria-live="polite">
        {result?.bullets.length > 0 && (
          <ul className="mt-space-md grid gap-space-sm md:grid-cols-2">
            {result.bullets.map((b) => <li key={b} className="rounded-lg bg-surface-container-lowest p-space-md text-body-md text-on-surface">{b}</li>)}
          </ul>
        )}
        {result?.message && <div className="mt-space-md"><Alert tone="info">{result.message}</Alert></div>}
        {error && <div className="mt-space-md"><Alert>{error}</Alert></div>}
      </div>
    </section>
  );
}

// ---------- announcements ----------

export function Announcements({ items }) {
  if (items.length === 0) return <Empty icon="campaign" title="No announcements">New posts from HR and Admin appear here.</Empty>;
  return (
    <ul className="space-y-space-sm">
      {items.map((a) => (
        <li key={a.id} className="rounded-lg bg-surface-container-low p-space-md">
          <p dir="auto" className="text-title-sm text-on-surface">{a.title}</p>
          <p dir="auto" className="mt-1 line-clamp-3 whitespace-pre-line text-body-md text-on-surface-variant">{a.body}</p>
          <p className="mt-2 text-body-sm text-outline">
            <bdi>{a.posted_by.email}</bdi> · {timeAgo(a.created_at)}{a.expires_on && ` · ${t("until {date}", { date: formatDay(a.expires_on) })}`}
          </p>
        </li>
      ))}
    </ul>
  );
}
