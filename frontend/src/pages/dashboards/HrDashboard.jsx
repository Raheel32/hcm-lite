import { Link } from "react-router-dom";
import { useApi } from "../../api/useApi.js";
import { Avatar, Card, DashboardSkeleton, Empty, KpiCard, LoadError, PageHeader, Pill } from "../../components/cards.jsx";
import { BarList, Columns } from "../../components/charts.jsx";
import { Alert } from "../../components/ui.jsx";
import { formatDay, formatNumber, formatOfficeTime, formatPercent, plural } from "../../lib/format.js";
import { WarningRow } from "../InsightsPage.jsx";
import { AiSummary, Announcements, Filters, useFilters } from "./shared.jsx";

const ATTENDANCE = [
  { key: "present", label: "Present", color: "#00846d" },
  { key: "late", label: "Late", color: "#f0922b" },
  { key: "on_leave", label: "On leave", color: "#5448c8" },
  { key: "absent", label: "Absent", color: "#dc2626" },
];

export default function HrDashboard() {
  const filters = useFilters("this_month");
  const { data, error, loading, reload } = useApi(`/dashboard/hr?${filters.query}`);

  return (
    <div className="space-y-space-lg">
      <PageHeader title="HR overview"
        subtitle={data ? `Today is ${formatDay(data.kpis.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}.` : "Attendance, approvals and leave."}>
        <Filters filters={filters} periods={["this_week", "this_month", "last_month"]} />
      </PageHeader>
      {error ? <LoadError error={error} onRetry={reload} /> : !data ? <DashboardSkeleton /> : (
        <div className={`space-y-space-lg transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <Content data={data} filters={filters} />
        </div>
      )}
    </div>
  );
}

function Content({ data, filters }) {
  const { kpis, period } = data;
  const pending = kpis.pending_approvals;

  return (
    <>
      {kpis.headcount === 0 && !filters.department && (
        <Alert tone="info" title="No employees yet">Attendance and leave numbers appear once employees are registered.</Alert>
      )}

      <div className="grid gap-space-lg sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="Total headcount" icon="groups" value={formatNumber(kpis.headcount)} note="Employed today" />
        <KpiCard label="Present today" icon="co_present" value={formatNumber(kpis.present)} note={`${formatNumber(kpis.not_checked_in)} not checked in`} />
        <KpiCard label="On leave today" icon="beach_access" tone="purple" value={formatNumber(kpis.on_leave)} note="Approved leave" />
        <KpiCard label="Late today" icon="schedule" tone="amber" value={formatNumber(kpis.late_today)} note="Counted in present" />
        <KpiCard label="Pending approvals" icon="pending_actions" tone={pending.total ? "red" : "blue"} value={formatNumber(pending.total)}
          note={`${plural(pending.leave, "leave request")}, ${plural(pending.corrections, "correction")}`} />
      </div>

      <NeedsAttention department={filters.department} />
      <AiSummary dashboard="hr" filters={filters} />

      <div className="grid gap-space-lg lg:grid-cols-3">
        <Card title="Attendance trend" subtitle="Employees per working day" className="lg:col-span-2">
          {data.attendance_trend.length === 0 ? (
            <Empty icon="co_present" title="No attendance in this period">Working days appear here once people check in.</Empty>
          ) : (
            <>
              <Columns caption="Employees per working day by attendance status" series={ATTENDANCE} format={formatNumber}
                points={data.attendance_trend.map((d) => ({
                  key: d.date, label: formatDay(d.date), title: formatDay(d.date, { weekday: "short", day: "numeric", month: "short" }),
                  values: { present: d.present + d.half_day + d.missing_checkout, late: d.late, on_leave: d.on_leave, absent: d.absent },
                  extra: [["Half days", d.half_day], ["No check-out", d.missing_checkout], ["Attendance rate", formatPercent(d.attendance_rate)]],
                }))} />
              <p className="mt-space-sm text-body-sm text-on-surface-variant">Present includes half days and days without a check-out.</p>
            </>
          )}
        </Card>

        <Card title="Period totals" subtitle={filters.label}>
          <dl className="divide-y divide-surface-container">
            {[
              ["Attendance rate", formatPercent(period.attendance_rate)],
              ["Late arrivals", formatNumber(period.counts.late_arrivals) + (period.late_percent === null ? "" : ` (${formatPercent(period.late_percent)})`)],
              ["Absenteeism", formatPercent(period.absenteeism_percent)],
              ["Half days", formatNumber(period.counts.half_day)],
              ["Missing check-outs", formatNumber(period.counts.missing_checkout)],
              ["Leave days", formatNumber(period.counts.on_leave)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-space-sm py-2.5">
                <dt className="text-body-md text-on-surface-variant">{label}</dt>
                <dd className="tabular text-title-md text-on-surface">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <div className="grid gap-space-lg lg:grid-cols-2">
        <PendingInbox total={pending.total} department={filters.department} />
        <Card title="Most late arrivals" subtitle="Top five in this period">
          {data.top_late_comers.length === 0 ? <Empty icon="schedule" title="No late arrivals" /> : (
            <ul className="space-y-space-sm">
              {data.top_late_comers.map((p) => (
                <li key={p.employee_id} className="flex items-center gap-space-md rounded-lg bg-surface-container-low p-space-sm pr-space-md">
                  <Avatar name={p.full_name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-title-sm text-on-surface">{p.full_name}</p>
                    <p className="truncate text-body-sm text-on-surface-variant">{p.department} · {p.employee_code}</p>
                  </div>
                  <Pill tone="amber">{plural(p.late_count, "time")}</Pill>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Absenteeism by department" subtitle="Absent days as a share of expected working days">
          {data.absenteeism_by_department.length === 0 ? <Empty icon="domain" title="No attendance in this period" /> : (
            <BarList format={formatPercent} rows={data.absenteeism_by_department.map((d) => ({
              key: d.department_id, label: d.department, value: d.absenteeism_percent ?? 0,
              tip: `${plural(d.absent_days, "absent day")} of ${formatNumber(d.expected_working_days)} expected`,
            }))} />
          )}
        </Card>
        <Card title="Leave by type" subtitle="Approved working days">
          {data.leave_by_type.every((t) => t.days === 0) ? <Empty icon="event_available" title="No approved leave in this period" /> : (
            <BarList format={(v) => plural(v, "day")} rows={data.leave_by_type.map((t) => ({
              key: t.leave_type_id, label: t.leave_type, value: t.days, tip: plural(t.requests, "request"),
            }))} />
          )}
        </Card>
      </div>

      <LeaveUse rows={data.leave_utilization} year={data.leave_year} />
      <Card title="Announcements" subtitle="Active company posts"><Announcements items={data.announcements} /></Card>
    </>
  );
}

// The first absence warnings. Hidden when there are none, so the dashboard stays short.
function NeedsAttention({ department }) {
  const { data } = useApi(`/insights${department ? `?department_id=${department}` : ""}`);
  if (!data?.warnings.length) return null;
  const total = data.warnings.length;
  return (
    <Card title="Needs attention" subtitle="Unusual absences and lateness" action={<Pill tone="amber">{plural(total, "warning")}</Pill>}>
      <ul className="space-y-space-sm">{data.warnings.slice(0, 3).map((w) => <WarningRow key={`${w.employee.id}-${w.kind}`} warning={w} />)}</ul>
      <p className="mt-space-md text-title-sm text-primary"><Link to={`/insights${department ? `?department_id=${department}` : ""}`} className="hover:underline">{total > 3 ? `See all ${total}` : "Open people insights"}</Link></p>
    </Card>
  );
}

// A preview of what is waiting. Approving happens on the leave and attendance screens.
function PendingInbox({ total, department }) {
  const leave = useApi(`/leave?status=pending&limit=5${department ? `&department_id=${department}` : ""}`);
  // This endpoint has no department filter, so corrections are listed only for "All departments"
  const corrections = useApi("/attendance/corrections?status=pending&limit=5");
  const error = leave.error || corrections.error;

  const rows = [
    ...(leave.data?.items ?? []).map((l) => ({
      key: `leave-${l.id}`, name: l.employee.full_name, kind: l.leave_type.name, tone: "purple",
      text: `${formatDay(l.start_date)}${l.end_date !== l.start_date ? ` to ${formatDay(l.end_date)}` : ""} (${plural(l.days, "day")})`,
    })),
    ...(department ? [] : corrections.data?.items ?? []).map((c) => ({
      key: `correction-${c.id}`, name: c.employee.full_name, kind: "Correction", tone: "amber",
      text: [
        formatDay(c.date),
        c.requested_check_in && `in ${formatOfficeTime(c.requested_check_in)}`,
        c.requested_check_out && `out ${formatOfficeTime(c.requested_check_out)}`,
      ].filter(Boolean).join(", "),
    })),
  ].slice(0, 5);

  return (
    <Card title="Waiting for a decision" subtitle="Leave requests and attendance corrections" action={total > 0 && <Pill tone="red">{total} pending</Pill>}>
      {error ? <Empty icon="error" title="Could not load requests">{error.message}</Empty>
        : total === 0 ? <Empty icon="check_circle" title="Nothing is waiting" />
        : (
          <>
            <ul className="space-y-space-sm">
              {rows.map((r) => (
                <li key={r.key} className="flex items-center gap-space-md rounded-lg bg-surface-container-low p-space-sm pr-space-md">
                  <Avatar name={r.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-title-sm text-on-surface">{r.name}</p>
                    <p className="text-body-sm text-on-surface-variant">{r.text}</p>
                  </div>
                  <Pill tone={r.tone}>{r.kind}</Pill>
                </li>
              ))}
            </ul>
            {!leave.loading && !corrections.loading && total > rows.length && (
              <p className="mt-space-sm text-body-sm text-on-surface-variant">Showing {rows.length} of {total}.</p>
            )}
            <p className="mt-space-md flex gap-space-lg text-title-sm text-primary">
              <Link to="/leave" className="hover:underline">Review leave</Link>
              <Link to="/attendance?tab=corrections" className="hover:underline">Review corrections</Link>
            </p>
          </>
        )}
    </Card>
  );
}

function LeaveUse({ rows, year }) {
  const limited = rows.filter((r) => r.quota_total);
  return (
    <Card title="Leave used against quota" subtitle={`Approved days in ${year}, by department and type`}>
      {limited.length === 0 ? <Empty icon="event_available" title="No leave quotas to compare yet" /> : (
        <div className="max-h-80 overflow-auto">
          <table className="tabular w-full min-w-[32rem] text-left text-body-md">
            <thead className="sticky top-0 bg-surface-container-lowest text-label-md text-on-surface-variant">
              <tr>
                <th className="py-2 pr-3">Department</th>
                <th className="px-3 py-2">Leave type</th>
                <th className="px-3 py-2 text-right">Used</th>
                <th className="px-3 py-2 text-right">Quota</th>
                <th className="py-2 pl-3 text-right">Share</th>
              </tr>
            </thead>
            <tbody>
              {limited.map((r) => (
                <tr key={`${r.department_id}-${r.leave_type_id}`} className="border-t border-surface-container">
                  <td className="py-2.5 pr-3 text-on-surface">{r.department}</td>
                  <td className="px-3 py-2.5">{r.leave_type}</td>
                  <td className="px-3 py-2.5 text-right">{r.approved_days}</td>
                  <td className="px-3 py-2.5 text-right">{r.quota_total}</td>
                  <td className="py-2.5 pl-3 text-right text-on-surface">{formatPercent(r.utilization_percent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
