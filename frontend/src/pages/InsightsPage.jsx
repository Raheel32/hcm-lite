import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useApi } from "../api/useApi.js";
import { Card, DashboardSkeleton, Empty, KpiCard, LoadError, PageHeader, Pill, Select } from "../components/cards.jsx";
import { Alert, Icon } from "../components/ui.jsx";
import { formatNumber, plural } from "../lib/format.js";

const KIND = {
  no_check_in: { label: "No check-in yet", icon: "login" },
  streak: { label: "Days in a row", icon: "event_busy" },
  many: { label: "Many absences", icon: "event_busy" },
  weekday: { label: "Same weekday", icon: "calendar_month" },
  days_off: { label: "Next to days off", icon: "calendar_month" },
  late: { label: "Often late", icon: "schedule" },
};
const LEVEL = { high: ["red", "High"], medium: ["amber", "Medium"], low: ["teal", "Low"] };

export function WarningRow({ warning: w }) {
  return (
    <li className="flex items-start gap-space-md rounded-lg bg-surface-container-low p-space-md">
      <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${w.severity === "high" ? "bg-error-container text-on-error-container" : "bg-tertiary-fixed text-on-tertiary-fixed-variant"}`}>
        <Icon name={KIND[w.kind].icon} className="text-[20px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-space-sm gap-y-1">
          <Link to={`/attendance/employees/${w.employee.id}`} className="text-title-sm text-on-surface hover:text-primary hover:underline [overflow-wrap:anywhere]">{w.employee.full_name}</Link>
          <span className="text-body-sm text-on-surface-variant">{w.employee.employee_code} · {w.employee.department}</span>
        </p>
        <p className="text-body-md text-on-surface-variant">{w.text}</p>
      </div>
      <span className="hidden shrink-0 sm:block"><Pill tone={w.severity === "high" ? "red" : "amber"}>{KIND[w.kind].label}</Pill></span>
    </li>
  );
}

// HR and Admin: who may need a conversation, and why
export default function InsightsPage() {
  const [params, setParams] = useSearchParams();
  const department = params.get("department_id") ?? "";
  const { data, error, loading, reload } = useApi(`/insights${department ? `?department_id=${department}` : ""}`);
  const departments = useApi("/departments?include_inactive=true");

  return (
    <div className="space-y-space-lg">
      <PageHeader title="People insights" subtitle="Absence patterns and signs that someone may leave, worked out from attendance.">
        <Select label="Department" icon="domain" value={department} onChange={(v) => setParams(v ? { department_id: v } : {}, { replace: true })}
          options={[{ value: "", label: "All departments" }, ...(departments.data ?? []).map((d) => ({ value: String(d.id), label: d.name }))]} />
      </PageHeader>
      <Alert tone="info" title="A reason to talk, not proof">
        These are simple rules, not predictions. Ask the person first: there may be a good reason. Never use them alone to decide about pay, a contract or a dismissal.
      </Alert>
      {error ? <LoadError error={error} onRetry={reload} /> : !data ? <DashboardSkeleton /> : (
        <div className={`space-y-space-lg transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <Content data={data} />
        </div>
      )}
    </div>
  );
}

function Content({ data }) {
  const urgent = data.warnings.filter((w) => w.severity === "high").length;
  const count = (level) => data.risks.filter((r) => r.level === level).length;
  return (
    <>
      <div className="grid grid-cols-2 gap-space-md xl:grid-cols-4 xl:gap-space-lg">
        <KpiCard label="Absence warnings" icon="event_busy" tone={urgent ? "red" : "blue"} value={formatNumber(data.warnings.length)} note={urgent ? `${urgent} to look at first` : "Nothing urgent"} />
        <KpiCard label="High risk" icon="trending_down" tone={count("high") ? "red" : "teal"} value={formatNumber(count("high"))} note="55 points or more" />
        <KpiCard label="Medium risk" icon="trending_down" tone="amber" value={formatNumber(count("medium"))} note="30 to 54 points" />
        <KpiCard label="Too little data" icon="pending_actions" tone="blue" value={formatNumber(data.not_enough_data.length)} note={`Under ${data.min_working_days} working days`} />
      </div>

      <Card title="Absence warnings" subtitle={`Finished working days of the last ${data.window_days} days. Approved leave never counts.`}>
        {data.warnings.length === 0 ? <Empty icon="check_circle" title="No warnings">Unusual absences and lateness appear here.</Empty> : (
          <ul className="space-y-space-sm">{data.warnings.map((w) => <WarningRow key={`${w.employee.id}-${w.kind}`} warning={w} />)}</ul>
        )}
      </Card>

      <Risks data={data} />
      <HowItWorks data={data} />
    </>
  );
}

function Risks({ data }) {
  const [all, setAll] = useState(false);
  const raised = data.risks.filter((r) => r.level !== "low");
  const shown = all ? data.risks : raised;
  const hidden = data.risks.length - raised.length;
  return (
    <Card title="Attrition risk" subtitle="How many signs there are that someone may leave, from 0 to 100. Open a person to see every reason.">
      {data.risks.length === 0 ? (
        <Empty icon="pending_actions" title="Not enough data yet">A score needs {data.min_working_days} finished working days after someone's first check-in.</Empty>
      ) : (
        <>
          {shown.length === 0 ? <Empty icon="check_circle" title="Nobody has a raised risk" /> : (
            <ul className="space-y-space-sm">{shown.map((r) => <RiskRow key={r.employee.id} risk={r} />)}</ul>
          )}
          {hidden > 0 && (
            <button type="button" onClick={() => setAll(!all)} className="mt-space-md self-start text-title-sm text-primary hover:underline">
              {all ? "Hide people with a low risk" : `Show ${plural(hidden, "person", "people")} with a low risk`}
            </button>
          )}
          {data.not_enough_data.length > 0 && (
            <p className="mt-space-md text-body-sm text-on-surface-variant [overflow-wrap:anywhere]">
              No score yet, too few working days: {data.not_enough_data.slice(0, 10).map((e) => e.full_name).join(", ")}{data.not_enough_data.length > 10 && ` and ${data.not_enough_data.length - 10} more`}.
            </p>
          )}
        </>
      )}
    </Card>
  );
}

function RiskRow({ risk: r }) {
  const [tone, label] = LEVEL[r.level];
  return (
    <li>
      <details className="group rounded-lg bg-surface-container-low">
        <summary className="flex cursor-pointer list-none items-center gap-space-sm p-space-md sm:gap-space-md [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-title-sm text-on-surface [overflow-wrap:anywhere]">{r.employee.full_name}</span>
            <span className="block text-body-sm text-on-surface-variant">{r.employee.designation}, {r.employee.department}</span>
          </span>
          <span aria-hidden="true" className="hidden h-2 w-32 overflow-hidden rounded-full bg-surface-container-highest md:block">
            <span className="block h-full rounded-full bg-on-surface-variant" style={{ width: `${r.score}%` }} />
          </span>
          <span className="tabular w-8 text-right text-title-md text-on-surface"><span className="sr-only">Score </span>{r.score}</span>
          <span className="text-right sm:w-20"><Pill tone={tone}>{label}</Pill></span>
          <Icon name="expand_more" className="text-[20px] text-on-surface-variant transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-surface-container px-space-md pb-space-md pt-space-sm">
          {r.reasons.length === 0 ? <p className="text-body-md text-on-surface-variant">No signs found.</p> : (
            <ul className="divide-y divide-surface-container">
              {r.reasons.map((reason) => (
                <li key={reason.text} className="flex justify-between gap-space-md py-2 text-body-md">
                  <span className="min-w-0 text-on-surface-variant">{reason.text}</span>
                  <span className="tabular shrink-0 text-title-sm text-on-surface">+{reason.points}</span>
                </li>
              ))}
            </ul>
          )}
          <Link to={`/employees/${r.employee.id}`} className="mt-space-sm inline-block text-title-sm text-primary hover:underline">Open profile</Link>
        </div>
      </details>
    </li>
  );
}

function HowItWorks({ data }) {
  const rules = [
    ["Absences", `5, 10 or 20% of the working days in the last ${data.risk_days} days`, "10, 20 or 30"],
    ["Rising absences", "More than twice as many as in the 30 days before", "5"],
    ["Late arrivals", "10, 25 or 40% of the days worked", "5, 10 or 15"],
    ["Half days", `3 or more in the last ${data.risk_days} days`, "10"],
    ["Time with the company", "In the second or first year", "10 or 15"],
    ["Salary", "15% or more below the average of the same designation, when it has at least 3 people", "15"],
    ["Rejected leave", `Each request in the last ${data.window_days} days, at most 2`, "5"],
  ];
  return (
    <details className="rounded-xl bg-surface-container-lowest p-space-lg shadow-card">
      <summary className="cursor-pointer text-title-md text-on-surface">How the score is worked out</summary>
      <div className="mt-space-md overflow-x-auto">
        <table className="w-full text-left text-body-md">
          <thead><tr className="text-label-sm uppercase tracking-wider text-on-surface-variant"><th className="py-2 pr-3">Sign</th><th className="py-2 pr-3">Counts when</th><th className="py-2 text-right">Points</th></tr></thead>
          <tbody>
            {rules.map(([sign, when, points]) => (
              <tr key={sign} className="border-t border-surface-container align-top">
                <td className="py-2 pr-3 text-on-surface">{sign}</td><td className="py-2 pr-3 text-on-surface-variant">{when}</td><td className="tabular py-2 text-right text-on-surface">{points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-space-md list-disc space-y-1 pl-5 text-body-md text-on-surface-variant">
        <li>Approved leave, sick leave and gender are never used.</li>
        <li>Days count from a person's first check-in, so the time before the company used this app is left out.</li>
        <li>No AI is involved, and nothing on this page is sent to the AI service.</li>
      </ul>
    </details>
  );
}
