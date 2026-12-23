import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Avatar, Empty, LoadError, PageHeader, Select } from "../../components/cards.jsx";
import { IconButton, Modal, Pager, SearchBox, TD, TH } from "../../components/forms.jsx";
import { EmptyRequests, Facts, RequestList, RequestRow, ReviewDialog, StatusTabs } from "../../components/requests.jsx";
import { PhotoDialog } from "../../components/Camera.jsx";
import DownloadButton from "../../components/DownloadButton.jsx";
import { Alert, Button, Icon } from "../../components/ui.jsx";
import { formatDay, formatMonth, formatOfficeTime, parseDay, toDay } from "../../lib/format.js";
import { BackLink } from "../employees/shared.jsx";
import { DAY, DayPills, MonthView, dayFacts, thisMonth } from "./month.jsx";
import { requestedTimes } from "./MyAttendancePage.jsx";

const LONG = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
const LIMIT = 50;

// HR and Admin: who was in on a day, and the corrections employees asked for
export default function BoardPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "corrections" ? "corrections" : "board";
  const pending = useApi("/attendance/corrections?status=pending&limit=1");
  const tabs = [["board", "Daily board", "co_present"], ["corrections", "Corrections", "pending_actions"]];

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Attendance board" subtitle="Daily attendance and correction requests." />
      <div role="group" aria-label="Attendance views" className="flex gap-1 rounded-xl bg-surface-container p-1.5">
        {tabs.map(([key, label, icon]) => (
          <button key={key} type="button" aria-pressed={key === tab} onClick={() => setParams(key === "board" ? {} : { tab: key }, { replace: true })}
            className={`flex items-center gap-2 rounded-lg px-2 py-2 text-title-sm transition-colors sm:px-4 ${key === tab ? "bg-surface-container-lowest text-primary shadow-sm" : "text-on-surface-variant hover:bg-surface-container-high"}`}>
            <Icon name={icon} className="text-[20px]" /> {label}
            {key === "corrections" && pending.data?.total > 0 && <span className="tabular rounded-full bg-error-container px-2 py-0.5 text-label-sm text-on-error-container">{pending.data.total}</span>}
          </button>
        ))}
      </div>
      {tab === "board" ? <DailyBoard /> : <Corrections onDecided={pending.reload} />}
    </div>
  );
}

function DailyBoard() {
  const today = toDay(new Date());
  const [params, setParams] = useSearchParams();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date") : today;
  const department = params.get("department_id") ?? "";
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const departments = useApi("/departments?include_inactive=true");
  const camera = useApi("/settings/camera").data?.ask_for_photo;
  const [photo, setPhoto] = useState(null); // whose check-in photo is open

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(text.trim()); setOffset(0); }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const query = new URLSearchParams({ date: day, limit: LIMIT, offset });
  if (department) query.set("department_id", department);
  if (search) query.set("search", search);
  if (status) query.set("status", status);
  const { data, error, loading, reload } = useApi(`/attendance/board?${query}`);

  // The day and department stay in the address, so Back from a person returns to the same board
  function change(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setStatus("");
    setOffset(0);
  }
  const move = (by) => {
    const d = parseDay(day);
    const next = toDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + by));
    change("date", next === today ? "" : next);
  };

  const summary = data?.summary ?? {};
  const everyone = Object.values(summary).reduce((a, b) => a + b, 0);
  const chips = [["", "Everyone", everyone], ...Object.keys(DAY).filter((s) => summary[s] || s === status).map((s) => [s, DAY[s].label, summary[s] ?? 0])];

  return (
    <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
      <div className="space-y-space-md p-space-md">
        <div className="flex flex-wrap items-center justify-between gap-space-sm">
          <h2 className="text-title-md text-on-surface">{formatDay(day, LONG)}{day === today && <span className="text-on-surface-variant"> (today)</span>}</h2>
          <div className="flex items-center gap-1">
            <IconButton icon="chevron_left" label="Previous day" onClick={() => move(-1)} />
            <input type="date" aria-label="Date" value={day} min="2000-01-01" max={today} onChange={(e) => e.target.value && change("date", e.target.value === today ? "" : e.target.value)}
              className="rounded-lg border border-on-surface/15 bg-surface-container-lowest px-3 py-2 text-title-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/25" />
            <IconButton icon="chevron_right" label="Next day" disabled={day >= today} onClick={() => move(1)} />
            <IconButton icon="refresh" label="Refresh" onClick={reload} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <SearchBox label="Search name, code or email" value={text} onChange={setText} className="w-full sm:w-72" />
          <Select label="Department" icon="domain" value={department} onChange={(v) => change("department_id", v)}
            options={[{ value: "", label: "All departments" }, ...(departments.data ?? []).map((d) => ({ value: String(d.id), label: d.name }))]} />
          <DownloadButton path={`/attendance/export?month=${day.slice(0, 7)}${department ? `&department_id=${department}` : ""}`} filename="attendance.csv"
            label={`Export ${formatMonth(day.slice(0, 7), "short")}`} />
        </div>
        {everyone > 0 && (
          <div role="group" aria-label="Status" className="flex flex-wrap gap-space-sm">
            {chips.map(([key, label, count]) => (
              <button key={key} type="button" aria-pressed={key === status} onClick={() => { setStatus(key); setOffset(0); }}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-label-md ${key === status ? "border-primary bg-primary text-on-primary" : "border-on-surface/15 text-on-surface hover:bg-surface-container-low"}`}>
                {DAY[key]?.dot && <span className={`h-2 w-2 rounded-full ${DAY[key].dot}`} />}
                {label} <span className="tabular">{count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {error ? <LoadError error={error} onRetry={reload} />
        : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
        : data.items.length === 0 ? (
          <Empty icon="co_present" title={search || department || status ? "No matches" : "Nobody was employed on this day"}>
            {search || department || status ? "Try another name or clear a filter." : "People appear here from their joining date."}
          </Empty>
        ) : (
          <>
            <table className="w-full table-fixed text-body-md lg:table-auto">
              <thead className="bg-surface-container-low">
                <tr>
                  <th className={TH}>Employee</th>
                  <th className={`${TH} hidden lg:table-cell`}>Department</th>
                  <th className={`${TH} hidden md:table-cell`}>Check in</th>
                  <th className={`${TH} hidden md:table-cell`}>Check out</th>
                  <th className={`${TH} hidden xl:table-cell`}>Hours</th>
                  <th className={`${TH} w-36`}>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((e) => {
                  const out = e.check_out ? formatOfficeTime(e.check_out) : e.check_in && day === today ? "Working" : "–";
                  return (
                    <tr key={e.employee_id} className="border-t border-surface-container hover:bg-surface-container-low/60">
                      <td className={TD}>
                        <Link to={`/attendance/employees/${e.employee_id}?month=${day.slice(0, 7)}`} className="group flex items-center gap-space-sm">
                          <span className="hidden sm:block"><Avatar name={e.full_name} /></span>
                          <span className="min-w-0">
                            <span className="block text-title-sm text-on-surface [overflow-wrap:anywhere] group-hover:text-primary group-hover:underline">{e.full_name}</span>
                            <span className="tabular block text-body-sm text-on-surface-variant">{e.employee_code}</span>
                            {e.check_in && <span className="tabular block text-body-sm text-on-surface-variant md:hidden">{formatOfficeTime(e.check_in)} – {out}</span>}
                          </span>
                        </Link>
                      </td>
                      <td className={`${TD} hidden lg:table-cell`}>{e.department.name}</td>
                      <td className={`${TD} tabular hidden md:table-cell`}>{formatOfficeTime(e.check_in)}</td>
                      <td className={`${TD} tabular hidden md:table-cell`}>{out}</td>
                      <td className={`${TD} tabular hidden xl:table-cell`}>{e.worked_hours === null ? "–" : Number(e.worked_hours.toFixed(1))}</td>
                      <td className={TD}>
                        <span className="flex flex-wrap items-center gap-1">
                          <DayPills entry={e} />
                          {e.has_photo && <IconButton icon="photo_camera" label={`Check-in photo of ${e.full_name}`} onClick={() => setPhoto(e)} />}
                          {camera && !e.has_photo && e.source === "web" && <span className="text-body-sm text-on-surface-variant">No photo</span>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Pager offset={offset} limit={LIMIT} total={data.total} noun="employee" onChange={(v) => { setOffset(v); window.scrollTo(0, 0); }} />
          </>
        )}
      {photo && <PhotoDialog employeeId={photo.employee_id} day={day} name={photo.full_name} onClose={() => setPhoto(null)} />}
    </section>
  );
}

function Corrections({ onDecided }) {
  const isHr = useAuth().user.role === "hr";
  const [status, setStatus] = useState("pending");
  const [open, setOpen] = useState(null);
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);

  return (
    <div className="space-y-space-lg">
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card">
        <div className="p-space-md"><StatusTabs value={status} onChange={setStatus} /></div>
        <RequestList key={version} path="/attendance/corrections" query={status && `&status=${status}`} noun="request"
          empty={<EmptyRequests icon="history" status={status}>New correction requests appear here.</EmptyRequests>}
          renderItem={(c) => (
            <RequestRow key={c.id} person={c.employee.full_name} title={`${c.employee.full_name} · ${c.employee.employee_code}`}
              detail={`${formatDay(c.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}: ${requestedTimes(c)}`}
              reason={c.reason} status={c.status} comment={c.review_comment}>
              <Button variant="secondary" onClick={() => { setNotice(""); setOpen(c); }}>{isHr && c.status === "pending" ? "Review" : "Details"}</Button>
            </RequestRow>
          )} />
      </section>
      {open && (
        <ReviewDialog title={`Correction for ${open.employee.full_name}`} subtitle={formatDay(open.date, LONG)} icon="history" path={`/attendance/corrections/${open.id}`}
          canDecide={isHr && open.status === "pending"} onClose={() => setOpen(null)}
          onDone={(result) => { setOpen(null); setNotice(`${open.employee.full_name}'s correction was ${result}.`); setVersion((v) => v + 1); onDecided(); }}>
          <table className="tabular w-full rounded-lg bg-surface-container-low text-body-md">
            <thead><tr><td /><th className={TH}>Now</th><th className={TH}>Requested</th></tr></thead>
            <tbody>
              {[["Check in", "check_in"], ["Check out", "check_out"]].map(([label, key]) => (
                <tr key={key} className="border-t border-surface-container-high">
                  <th className={`${TD} text-start font-normal text-on-surface-variant`}>{label}</th>
                  <td className={TD}>{formatOfficeTime(open.current?.[key])}</td>
                  <td className={`${TD} text-title-sm text-primary`}>{open[`requested_${key}`] ? formatOfficeTime(open[`requested_${key}`]) : "No change"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Facts rows={[
            open.current && ["Day status now", <DayPills key="s" entry={open.current} />],
            ["Reason", open.reason],
            open.reviewed_by && ["Decided by", open.reviewed_by],
            open.review_comment && ["HR note", open.review_comment],
          ]} />
        </ReviewDialog>
      )}
    </div>
  );
}

// One employee's month, opened from the board or the profile
export function EmployeeAttendancePage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get("month") ?? "") ? params.get("month") : thisMonth();
  const [entry, setEntry] = useState(null);
  const { data: employee } = useApi(`/employees/${id}`);

  return (
    <div className="space-y-space-lg">
      <BackLink to="/attendance">Attendance board</BackLink>
      <PageHeader title={employee ? employee.full_name : "Attendance"} subtitle={employee ? `${employee.employee_code} · ${employee.designation.name}, ${employee.department.name}` : "Monthly attendance"}>
        {employee && <Link to={`/employees/${id}`} className="text-title-sm text-primary hover:underline">Open profile</Link>}
      </PageHeader>
      <MonthView key={id} path={`/attendance/employees/${id}`} month={month} onMonth={(m) => setParams({ month: m }, { replace: true })} onDay={setEntry} />
      {entry && (
        <Modal title={formatDay(entry.date, LONG)} subtitle={employee?.full_name} icon="calendar_month" onClose={() => setEntry(null)}>
          <div className="p-space-lg"><Facts rows={dayFacts(entry)} /></div>
        </Modal>
      )}
    </div>
  );
}
