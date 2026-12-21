import { useEffect, useState } from "react";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Card, DashboardSkeleton, Empty, LoadError, PageHeader, Pill } from "../../components/cards.jsx";
import { Alert, Button } from "../../components/ui.jsx";
import { formatDay, formatDuration, formatMoney, formatMonth, formatOfficeTime, parseDay, plural, toDay } from "../../lib/format.js";
import { Announcements } from "./shared.jsx";

export default function EmployeeDashboard() {
  const { data, error, reload } = useApi("/dashboard/me");
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <DashboardSkeleton />;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <div className="space-y-space-lg">
      <PageHeader title={`${greeting}, ${data.employee.full_name.split(" ")[0]}`} subtitle={`${data.employee.full_name} · ${data.employee.employee_code}`} />
      <div className="grid gap-space-lg lg:grid-cols-5">
        <TodayCard today={data.today} lateCount={data.late_count_month} month={data.month} onChange={reload} />
        <WeekCard week={data.week} today={data.today} />
      </div>
      <LeaveBalances balance={data.leave_balance} />
      <div className="grid gap-space-lg lg:grid-cols-2">
        <PayslipCard slip={data.last_payslip} />
        <Card title="Announcements" subtitle="Company news"><Announcements items={data.announcements} /></Card>
      </div>
    </div>
  );
}

// ---------- check in and out ----------

const DAY_OFF = {
  weekend: "Today is a weekend day.",
  holiday: "Today is a holiday.",
  on_leave: "You are on approved leave today.",
};

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function TodayCard({ today, lateCount, month, onChange }) {
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  async function send(action) {
    setBusy(true);
    setError("");
    try {
      await api(`/attendance/${action}`, { method: "POST" });
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirming(false);
      setBusy(false);
      onChange(); // reload also after an error such as "already checked in": the server's record is the truth
    }
  }

  const working = today?.check_in && !today.check_out;
  const done = today?.check_in && today.check_out;
  let status = null;
  if (today?.check_in) status = today.is_late ? ["amber", "Late arrival"] : ["teal", "On time"];
  else if (today) status = DAY_OFF[today.status] ? ["purple", "Day off"] : ["blue", "Not checked in"];

  return (
    <Card title="Today" className="lg:col-span-3" action={status && <Pill tone={status[0]}>{status[1]}</Pill>}
      subtitle={now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
      <div className="flex flex-wrap items-end justify-between gap-space-md">
        <div>
          <p className="text-label-sm uppercase tracking-wider text-on-surface-variant">Your local time</p>
          <p className="tabular text-headline-lg text-on-surface sm:text-display">
            {now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </p>
        </div>
        {working && <p className="tabular rounded-lg bg-surface-container px-3 py-2 text-title-md text-primary">Working for {formatDuration(now - new Date(today.check_in))}</p>}
        {done && <p className="tabular rounded-lg bg-surface-container px-3 py-2 text-title-md text-primary">Worked {formatDuration(today.worked_hours * 3600000)}</p>}
      </div>

      <dl className="my-space-lg grid grid-cols-1 gap-space-sm sm:grid-cols-3">
        {[
          ["Checked in", formatOfficeTime(today?.check_in)],
          ["Checked out", formatOfficeTime(today?.check_out)],
          [`Late in ${formatMonth(month).split(" ")[0]}`, plural(lateCount, "day")],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-surface-container-low p-space-md">
            <dt className="text-body-sm text-on-surface-variant">{label}</dt>
            <dd className="tabular text-headline-sm text-on-surface">{value}</dd>
          </div>
        ))}
      </dl>

      {error && <div className="mb-space-md"><Alert onClose={() => setError("")}>{error}</Alert></div>}

      <div className="mt-auto flex flex-wrap items-center gap-space-sm">
        {!today && <p className="text-body-md text-on-surface-variant">Check-in opens on your joining date.</p>}
        {today && !today.check_in && (
          <>
            <Button size="lg" icon="login" disabled={busy} onClick={() => send("check-in")}>{busy ? "Checking in…" : "Check in"}</Button>
            {DAY_OFF[today.status] && <p className="text-body-md text-on-surface-variant">{DAY_OFF[today.status]}</p>}
          </>
        )}
        {working && !confirming && <Button size="lg" variant="danger" icon="logout" onClick={() => setConfirming(true)}>Check out</Button>}
        {working && confirming && (
          <>
            <p className="w-full text-body-md text-on-surface">Check out now? You can do this only once a day.</p>
            <Button size="lg" variant="danger" disabled={busy} onClick={() => send("check-out")}>{busy ? "Checking out…" : "Yes, check out"}</Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>Keep working</Button>
          </>
        )}
        {done && <p className="text-body-md text-on-surface-variant">Your day is recorded.</p>}
      </div>
    </Card>
  );
}

// ---------- hours this week ----------

function WeekCard({ week, today }) {
  // A week can start in the previous month, so ask for the month at each end
  const first = useApi(`/attendance/me?month=${week.week_start.slice(0, 7)}`);
  const last = useApi(`/attendance/me?month=${(today?.date ?? week.week_end).slice(0, 7)}`);
  const entries = Object.fromEntries([...(first.data?.days ?? []), ...(last.data?.days ?? [])].map((d) => [d.date, d]));
  if (today) entries[today.date] = today; // fresh right after a check-out
  const start = parseDay(week.week_start);
  const days = Array.from({ length: 7 }, (_, i) => toDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
  const left = Math.max(0, week.target_hours - week.worked_hours);
  const percent = Math.min(100, Math.round(week.percent));

  return (
    <Card title="Hours this week" subtitle={`${formatDay(week.week_start)} to ${formatDay(week.week_end)}`} className="lg:col-span-2">
      <div className="flex items-baseline justify-between gap-space-sm">
        <p className="tabular text-metric-kpi text-on-surface">
          {Number(week.worked_hours.toFixed(1))} <span className="text-title-md text-on-surface-variant">/ {week.target_hours} h</span>
        </p>
        <Pill tone="teal">{Math.round(week.percent)}%</Pill>
      </div>
      <div className="mt-space-sm h-2.5 overflow-hidden rounded-full bg-surface-container" role="progressbar"
        aria-label="Hours worked this week" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-primary-container" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-2 text-body-sm text-on-surface-variant">{left > 0 ? `${Number(left.toFixed(1))} hours to go` : "Weekly target reached"}</p>

      <div className="mt-auto pt-space-lg">
        <p className="mb-space-sm text-label-sm uppercase tracking-wider text-on-surface-variant">Completed days, in hours</p>
        <ul className="flex gap-space-xs">
          {days.map((d) => {
            const hours = entries[d]?.worked_hours;
            return (
              <li key={d} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <span className="tabular text-body-sm text-on-surface">{hours != null ? Number(hours.toFixed(1)) : "–"}</span>
                <span className="flex h-16 w-full items-end justify-center rounded bg-surface-container-low">
                  <span className="w-full max-w-6 rounded-t bg-primary-container" style={{ height: `${Math.min(100, (hours ?? 0) * 10)}%` }} />
                </span>
                <span className={`text-label-sm ${d === today?.date ? "text-primary" : "text-on-surface-variant"}`}>{formatDay(d, { weekday: "short" })}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

// ---------- leave ----------

function LeaveBalances({ balance }) {
  return (
    <section>
      <h2 className="text-title-md text-on-surface">Leave balance</h2>
      <p className="mb-space-md text-body-sm text-on-surface-variant">Working days for {balance.year}</p>
      {balance.items.length === 0 ? (
        <Card><Empty icon="event_busy" title="No leave types yet">Your Admin has not set up leave types.</Empty></Card>
      ) : (
        <div className="grid gap-space-lg sm:grid-cols-2 xl:grid-cols-4">
          {balance.items.map((b) => (
            <Card key={b.leave_type_id}>
              <div className="flex items-start justify-between gap-space-sm">
                <h3 className="text-title-sm text-on-surface">{b.leave_type}</h3>
                <Pill tone={b.is_paid ? "teal" : "amber"}>{b.is_paid ? "Paid" : "Unpaid"}</Pill>
              </div>
              <p className="tabular mt-space-md text-metric-kpi text-on-surface">
                {b.is_unlimited ? b.used : b.remaining}{" "}
                <span className="text-title-sm text-on-surface-variant">{b.is_unlimited ? "days used" : "days left"}</span>
              </p>
              {!b.is_unlimited && (
                <div className="mt-space-sm h-2 overflow-hidden rounded-full bg-surface-container">
                  <div className="h-full rounded-full bg-primary-container" style={{ width: `${b.yearly_quota ? (b.remaining / b.yearly_quota) * 100 : 0}%` }} />
                </div>
              )}
              <p className="mt-2 text-body-sm text-on-surface-variant">
                {b.is_unlimited ? "No yearly limit" : `${b.used} of ${b.yearly_quota} used`}{b.pending > 0 && `, ${b.pending} pending`}
              </p>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------- payslip ----------

function PayslipCard({ slip }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true);
    setError("");
    try {
      const res = await api(`/payroll/payslips/${slip.id}/pdf`, { raw: true });
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `payslip-${slip.period}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Latest payslip" subtitle={slip ? formatMonth(slip.period) : "From finalized payroll"}>
      {!slip ? <Empty icon="receipt_long" title="No payslip yet">It appears here after the Admin finalizes payroll.</Empty> : (
        <>
          <div className="rounded-lg bg-surface-container-low p-space-lg">
            <p className="text-label-sm uppercase tracking-wider text-on-surface-variant">Net pay</p>
            <p className="tabular text-headline-lg-mobile text-on-surface sm:text-headline-lg">{formatMoney(slip.net_pay)}</p>
          </div>
          <dl className="my-space-md space-y-2 text-body-md">
            <div className="flex justify-between gap-2"><dt className="text-on-surface-variant">Gross pay</dt><dd className="tabular text-on-surface">{formatMoney(slip.gross_pay)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-on-surface-variant">Deductions and tax</dt><dd className="tabular text-on-surface">{formatMoney(slip.gross_pay - slip.net_pay)}</dd></div>
          </dl>
          {error && <div className="mb-space-md"><Alert onClose={() => setError("")}>{error}</Alert></div>}
          <Button icon="download" disabled={busy} onClick={download} className="mt-auto">{busy ? "Preparing…" : "Download PDF"}</Button>
        </>
      )}
    </Card>
  );
}
