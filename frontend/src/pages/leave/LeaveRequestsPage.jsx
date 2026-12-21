import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { PageHeader, Select } from "../../components/cards.jsx";
import { EmptyRequests, Facts, RequestList, RequestRow, ReviewDialog, StatusTabs } from "../../components/requests.jsx";
import { Alert, Button } from "../../components/ui.jsx";
import { formatRange, plural, timeAgo } from "../../lib/format.js";

// HR decides on leave here. The Admin can follow along.
export default function LeaveRequestsPage() {
  const isHr = useAuth().user.role === "hr";
  const [status, setStatus] = useState("pending");
  const [type, setType] = useState("");
  const [department, setDepartment] = useState("");
  const [open, setOpen] = useState(null);
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const types = useApi("/leave-types?include_inactive=true");
  const departments = useApi("/departments?include_inactive=true");
  const names = (list) => (list.data ?? []).map((d) => ({ value: String(d.id), label: d.name }));
  const query = [["status", status], ["leave_type_id", type], ["department_id", department]].map(([k, v]) => (v ? `&${k}=${v}` : "")).join("");

  return (
    <div className="space-y-space-lg">
      <PageHeader title={isHr ? "Leave approvals" : "Leave requests"} subtitle={isHr ? "Review requests and decide." : "HR approves or rejects these requests."} />
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}

      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-space-sm p-space-md">
          <StatusTabs value={status} onChange={setStatus} />
          <div className="flex flex-wrap gap-space-sm">
            <Select label="Leave type" icon="event_available" value={type} onChange={setType} options={[{ value: "", label: "All leave types" }, ...names(types)]} />
            <Select label="Department" icon="domain" value={department} onChange={setDepartment} options={[{ value: "", label: "All departments" }, ...names(departments)]} />
          </div>
        </div>
        <RequestList key={version} path="/leave" query={query} noun="request"
          empty={<EmptyRequests icon="event_available" status={status}>New leave requests appear here.</EmptyRequests>}
          renderItem={(l) => (
            <RequestRow key={l.id} person={l.employee.full_name} title={`${l.employee.full_name} · ${l.employee.employee_code}`}
              detail={`${l.leave_type.name}, ${formatRange(l.start_date, l.end_date)} (${plural(l.days, "working day")})`}
              reason={l.reason} status={l.status} comment={l.review_comment}>
              <Button variant="secondary" onClick={() => { setNotice(""); setOpen(l); }}>{isHr && l.status === "pending" ? "Review" : "Details"}</Button>
            </RequestRow>
          )} />
      </section>

      {open && (
        <ReviewDialog title={`${open.leave_type.name} leave for ${open.employee.full_name}`} subtitle={`Requested ${timeAgo(open.created_at)}`} icon="event_available"
          path={`/leave/${open.id}`} canDecide={isHr && open.status === "pending"} onClose={() => setOpen(null)}
          onDone={(result) => { setOpen(null); setNotice(`${open.employee.full_name}'s leave was ${result}.`); setVersion((v) => v + 1); }}>
          <LeaveDetails leave={open} />
        </ReviewDialog>
      )}
    </div>
  );
}

function LeaveDetails({ leave }) {
  const year = leave.start_date.slice(0, 4);
  const { data: balance } = useApi(`/leave/employees/${leave.employee.id}/balance?year=${year}`);
  const { data: employee } = useApi(`/employees/${leave.employee.id}`);
  const item = balance?.items.find((b) => b.leave_type_id === leave.leave_type.id);
  const pending = leave.status === "pending";
  const after = item && !item.is_unlimited ? item.yearly_quota - item.used - leave.days : null; // approved days only, as the server checks it

  return (
    <>
      <Facts rows={[
        ["Dates", formatRange(leave.start_date, leave.end_date)],
        ["Working days", leave.days],
        ["Pay", leave.leave_type.is_paid ? "Paid" : "Unpaid, deducted in payroll"],
        item && [`Approved in ${year}`, item.is_unlimited ? `${plural(item.used, "day")}, no yearly limit` : `${item.used} of ${plural(item.yearly_quota, "day")}`],
        pending && after !== null && after >= 0 && ["Left after approval", plural(after, "day")],
        ["Reason", leave.reason],
        leave.reviewed_by && ["Decided by", leave.reviewed_by],
        leave.review_comment && ["HR note", leave.review_comment],
      ]} />
      {pending && after !== null && after < 0 && <Alert tone="warning">Approving this would go over the yearly quota, so the server will refuse it.</Alert>}
      {employee && ["pending", "approved"].includes(leave.status) && <AlsoAway leave={leave} department={employee.department} />}
      <Link to={`/employees/${leave.employee.id}`} className="inline-block text-title-sm text-primary hover:underline">Open profile</Link>
    </>
  );
}

// Colleagues in the same department whose approved leave touches these dates
function AlsoAway({ leave, department }) {
  const { data, error } = useApi(`/leave?status=approved&department_id=${department.id}&limit=100`);
  if (error || !data) return null;
  const away = data.items.filter((l) => l.employee.id !== leave.employee.id && l.start_date <= leave.end_date && l.end_date >= leave.start_date);
  return (
    <div className="rounded-lg bg-surface-container-low p-space-md">
      <p className="text-title-sm text-on-surface">Also away in {department.name}</p>
      {away.length === 0 ? <p className="text-body-md text-on-surface-variant">Nobody else on these dates.</p> : (
        <ul className="mt-1 space-y-1 text-body-md text-on-surface-variant">
          {away.map((l) => <li key={l.id}>{l.employee.full_name}, {formatRange(l.start_date, l.end_date)}</li>)}
        </ul>
      )}
      {data.total > data.items.length && <p className="mt-1 text-body-sm text-on-surface-variant">Checked against the latest {data.items.length} approvals.</p>}
    </div>
  );
}
