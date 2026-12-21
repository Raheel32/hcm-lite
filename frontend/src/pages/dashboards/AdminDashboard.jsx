import { useApi } from "../../api/useApi.js";
import { Card, DashboardSkeleton, Empty, KpiCard, LoadError, PageHeader } from "../../components/cards.jsx";
import { BarList, Columns, SplitBar } from "../../components/charts.jsx";
import { Alert } from "../../components/ui.jsx";
import { formatMoney, formatMoneyShort, formatMonth, formatNumber, formatPercent, plural, timeAgo } from "../../lib/format.js";
import { AiSummary, Announcements, Filters, useFilters } from "./shared.jsx";

const GENDER = [
  { key: "female", label: "Female", color: "#00846d" },
  { key: "male", label: "Male", color: "#5448c8" },
  { key: "other", label: "Other", color: "#d97706" },
  { key: "unspecified", label: "Not specified", color: "#8b95a7" },
];
const NET_PAY = [{ key: "net", label: "Net pay", color: "#00846d" }];

const share = (value, total) => (total ? `${formatPercent((value / total) * 100)} of the total` : "");

export default function AdminDashboard() {
  const filters = useFilters("this_year");
  const { data, error, loading, reload } = useApi(`/dashboard/admin?${filters.query}`);

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Admin overview" subtitle="Company-wide workforce, payroll and governance.">
        <Filters filters={filters} periods={["this_month", "last_month", "this_year", "last_year"]} />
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
  const { kpis } = data;
  const { attrition_ytd: attrition, payroll_cost: payroll, average_salary: salary } = kpis;
  const drafts = payroll.draft_runs_excluded;
  const genders = Object.fromEntries(data.gender.map((g) => [g.gender, g.count]));
  const noPayroll = drafts > 0
    ? `${plural(drafts, "draft run")} in this period. Payroll counts once the Admin finalizes it.`
    : "Finalized payroll runs in this period appear here.";

  return (
    <>
      {kpis.headcount === 0 && !filters.department && (
        <Alert tone="info" title="No employees in this period">These cards fill in as HR registers employees and payroll is finalized.</Alert>
      )}

      <div className="grid gap-space-lg sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total headcount" icon="group" value={formatNumber(kpis.headcount)} note="Employed at the end of the period" />
        <KpiCard label="Attrition, year to date" icon="trending_down" tone="purple" value={formatPercent(attrition.percent)}
          note={`${plural(attrition.exits, "exit")}, average headcount ${attrition.average_headcount}`} />
        <KpiCard label="Payroll cost (gross)" icon="payments" tone="blue" unit="PKR" value={formatNumber(payroll.gross)}
          note={`${plural(payroll.finalized_runs, "finalized run")}${drafts ? `, ${plural(drafts, "draft")} not counted` : ""}`} />
        <KpiCard label="Average monthly gross" icon="wallet" tone="amber" unit={salary.gross !== null && "PKR"} value={salary.gross === null ? "–" : formatNumber(salary.gross)}
          note={`Across ${plural(salary.employees, "employee")}`} />
      </div>

      <AiSummary dashboard="admin" filters={filters} />

      <div className="grid gap-space-lg lg:grid-cols-2">
        <Card title="Headcount by department" subtitle="Employees at the end of the period">
          {data.headcount_by_department.length === 0 ? <Empty icon="group" title="No employees yet" /> : (
            <BarList format={formatNumber} rows={data.headcount_by_department.map((d) => ({
              key: d.department_id, label: d.department, value: d.headcount, tip: share(d.headcount, kpis.headcount),
            }))} />
          )}
        </Card>
        <Card title="Payroll cost by department" subtitle="Gross pay from finalized runs">
          {data.payroll_by_department.length === 0 ? <Empty icon="payments" title="No finalized payroll">{noPayroll}</Empty> : (
            <BarList format={formatMoney} rows={data.payroll_by_department.map((d) => ({
              key: d.department_id, label: d.department, value: d.gross,
              tip: `${share(d.gross, payroll.gross)}, net ${formatMoney(d.net)}`,
            }))} />
          )}
        </Card>

        <Card title="Payroll by month" subtitle="Net pay from finalized runs, in PKR">
          {data.payroll_by_month.length === 0 ? <Empty icon="calendar_month" title="No finalized payroll">{noPayroll}</Empty> : (
            <Columns caption="Net pay by month" series={NET_PAY} format={formatMoney} formatAxis={formatMoneyShort}
              points={data.payroll_by_month.map((m) => ({
                key: m.period, label: formatMonth(m.period, "short").split(" ")[0], title: formatMonth(m.period),
                values: { net: m.net }, extra: [["Gross", formatMoney(m.gross)], ["Employees", m.employees]],
              }))} />
          )}
        </Card>
        <Card title="Average salary by department" subtitle="Monthly gross per employee">
          {data.average_salary_by_department.length === 0 ? <Empty icon="wallet" title="No salaries yet" /> : (
            <BarList format={formatMoney} rows={data.average_salary_by_department.map((d) => ({
              key: d.department_id, label: d.department, value: d.average_gross ?? 0, tip: plural(d.employees, "employee"),
            }))} />
          )}
        </Card>

        <Card title="Gender and tenure" subtitle="Who works here, and for how long">
          {kpis.headcount === 0 ? <Empty icon="groups" title="No employees yet" /> : (
            <div className="space-y-space-lg">
              <SplitBar parts={GENDER.map((g) => ({ ...g, value: genders[g.key] ?? 0 }))} />
              <dl className="grid grid-cols-2 gap-space-sm sm:grid-cols-4">
                {data.tenure.map((t) => (
                  <div key={t.bucket} className="rounded-lg bg-surface-container-low p-space-sm text-center">
                    <dt className="text-body-sm text-on-surface-variant">{t.bucket}</dt>
                    <dd className="text-headline-sm text-on-surface">{t.count}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </Card>
        <Card title="Average salary by designation" subtitle="Monthly gross per employee">
          {data.average_salary_by_designation.length === 0 ? <Empty icon="wallet" title="No salaries yet" /> : (
            <BarList format={formatMoney} rows={data.average_salary_by_designation.map((d) => ({
              key: d.designation_id, label: d.designation, value: d.average_gross ?? 0, tip: plural(d.employees, "employee"),
            }))} />
          )}
        </Card>

        <Card title="Recent audit activity" subtitle="The last five recorded changes">
          {data.audit_feed.length === 0 ? <Empty icon="history" title="No activity yet" /> : (
            <ul className="space-y-space-sm">
              {data.audit_feed.map((a) => (
                <li key={a.id} className="rounded-lg bg-surface-container-low p-space-md">
                  <p className="text-title-sm text-on-surface [overflow-wrap:anywhere]">{a.summary}</p>
                  <p className="mt-1 text-body-sm text-on-surface-variant">{a.actor?.email ?? "System"} · {timeAgo(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Announcements" subtitle="Active company posts"><Announcements items={data.announcements} /></Card>
      </div>
    </>
  );
}
