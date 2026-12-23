import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Card, DashboardSkeleton, Empty, LoadError, Pill } from "../../components/cards.jsx";
import Documents from "../../components/Documents.jsx";
import { Modal, ModalActions } from "../../components/forms.jsx";
import { Alert, Button, Field } from "../../components/ui.jsx";
import { formatDay, formatMoney, parseDay, plural, toDay } from "../../lib/format.js";
import { BackLink, DATE, GENDERS, StatusPill } from "./shared.jsx";

export default function ProfilePage() {
  const { id } = useParams();
  return <Profile key={id} id={id} />;
}

function Profile({ id }) {
  const isHr = useAuth().user.role === "hr";
  const navigate = useNavigate();
  const [notice, setNotice] = useState(useLocation().state?.notice ?? "");
  const [exiting, setExiting] = useState(false);
  const { data: employee, error, reload } = useApi(`/employees/${id}`);

  if (error) return <div className="space-y-space-lg"><BackLink to="/employees">Employee directory</BackLink><LoadError error={error} onRetry={reload} /></div>;
  if (!employee) return <DashboardSkeleton />;
  const exited = employee.status === "exited";

  return (
    <div className="space-y-space-lg">
      <BackLink to="/employees">Employee directory</BackLink>
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}

      <section className="flex flex-col gap-space-lg rounded-xl bg-surface-container-lowest p-space-lg shadow-card md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-center gap-space-md">
          <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-surface-container-high text-headline-sm text-primary">
            {employee.full_name.split(" ").slice(0, 2).map((p) => p[0].toUpperCase()).join("")}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-space-sm">
              <h1 className="text-headline-md text-on-surface [overflow-wrap:anywhere]">{employee.full_name}</h1>
              <StatusPill status={employee.status} />
              {!exited && !employee.is_active && <Pill tone="red">Login off</Pill>}
            </div>
            <p className="text-body-md text-on-surface-variant">{employee.designation.name}, {employee.department.name}</p>
            <p className="tabular text-body-sm text-on-surface-variant">{employee.employee_code}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-space-sm">
          {isHr && !exited && <Button icon="edit" onClick={() => navigate(`/employees/${id}/edit`)}>Edit</Button>}
          <Button variant="secondary" icon="co_present" onClick={() => navigate(`/attendance/employees/${id}`)}>Attendance</Button>
          {isHr && !exited && <Button variant="secondary" icon="person_off" onClick={() => setExiting(true)}>Mark as exited</Button>}
        </div>
      </section>

      <div className="grid gap-space-lg lg:grid-cols-2">
        <Card title="Personal and contact">
          <Details rows={[
            ["Email", employee.email],
            ["Phone", employee.phone],
            ["Gender", GENDERS[employee.gender]],
            ["Address", employee.address],
          ]} />
        </Card>
        <Card title="Job">
          <Details rows={[
            ["Department", employee.department.name],
            ["Designation", employee.designation.name],
            ["Joined", `${formatDay(employee.join_date, DATE)}${tenure(employee)}`],
            ...(exited ? [["Exited", formatDay(employee.exit_date, DATE)]] : []),
            ["Login", employee.is_active ? "On" : "Off"],
          ]} />
        </Card>
        <Salary id={id} canEdit={isHr && !exited} />
        <LeaveBalance id={id} />
      </div>
      <Documents path={`/employees/${id}/documents`} employeeId={id} canEdit={isHr} title="Documents" subtitle="HR, the Admin and this employee can open them. Opening one is recorded in the audit log."
        empty={isHr ? "Add a contract, ID copy or certificate." : "HR adds them here."} />

      {exiting && <ExitDialog employee={employee} onClose={() => setExiting(false)}
        onDone={() => { setExiting(false); setNotice(`${employee.full_name} is marked as exited and can no longer sign in.`); reload(); }} />}
    </div>
  );
}

function tenure({ join_date, exit_date }) {
  const from = parseDay(join_date);
  const to = exit_date ? parseDay(exit_date) : new Date();
  if (from > to) return " (starts later)";
  const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() - (to.getDate() < from.getDate() ? 1 : 0);
  if (months < 1) return "";
  return ` (${[months >= 12 && plural(Math.floor(months / 12), "year"), months % 12 > 0 && plural(months % 12, "month")].filter(Boolean).join(" ")})`;
}

function Details({ rows }) {
  return (
    <dl className="divide-y divide-surface-container">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-space-md py-2.5">
          <dt className="shrink-0 text-body-md text-on-surface-variant">{label}</dt>
          <dd className="tabular min-w-0 text-end text-title-sm text-on-surface [overflow-wrap:anywhere]">{value || "–"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Salary({ id, canEdit }) {
  const { data, error, reload } = useApi(`/payroll/salary-structure/${id}`);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  return (
    <Card title="Monthly salary" subtitle="Before absences and unpaid leave"
      action={canEdit && data && <Button variant="secondary" icon="edit" onClick={() => { setNotice(""); setEditing(true); }}>Change</Button>}>
      {notice && <div className="mb-space-md"><Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert></div>}
      {editing && <SalaryDialog current={data} onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); setNotice("Salary saved. Payroll drafts use it after they are recalculated."); reload(); }} />}
      {error ? <Empty icon="error" title="Could not load the salary">{error.message}</Empty> : data && (
        <Details rows={[
          ["Basic", formatMoney(data.basic_salary)],
          ["House rent allowance", formatMoney(data.hra)],
          ["Medical allowance", formatMoney(data.medical)],
          ["Gross", formatMoney(data.gross_salary)],
          ["Estimated tax", formatMoney(data.estimated_monthly_tax)],
        ]} />
      )}
    </Card>
  );
}

function SalaryDialog({ current, onClose, onSaved }) {
  const [basic, setBasic] = useState(String(current.basic_salary));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/payroll/salary-structure/${current.employee.id}`, { method: "PUT", body: { basic_salary: Number(basic) } });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Change salary" subtitle={current.employee.full_name} icon="payments" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <Field id="basic_salary" label="Basic salary per month (PKR)" type="number" min={1} max={100000000} step="any" inputMode="decimal"
            value={basic} onChange={(e) => setBasic(e.target.value)} required hint={`Now ${formatMoney(current.basic_salary)}. House rent and medical allowances are added on top.`} />
          <p className="text-body-md text-on-surface-variant">Finalized payroll does not change. The change is recorded in the audit log.</p>
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Save salary" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function LeaveBalance({ id }) {
  const { data, error } = useApi(`/leave/employees/${id}/balance`);
  return (
    <Card title="Leave balance" subtitle={data ? `Working days for ${data.year}` : undefined}>
      {error ? <Empty icon="error" title="Could not load leave">{error.message}</Empty> : data && (
        data.items.length === 0 ? <Empty icon="event_busy" title="No leave types yet" /> : (
          <Details rows={data.items.map((b) => [
            b.leave_type,
            `${b.is_unlimited ? `${plural(b.used, "day")} used` : `${b.remaining} of ${b.yearly_quota} left`}${b.pending ? `, ${b.pending} pending` : ""}`,
          ])} />
        )
      )}
    </Card>
  );
}

function ExitDialog({ employee, onClose, onDone }) {
  const today = toDay(new Date());
  const [day, setDay] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const notStarted = employee.join_date > today;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/employees/${employee.id}/exit`, { method: "POST", body: { exit_date: day } });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={`Mark ${employee.full_name} as exited?`} icon="person_off" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <p className="text-body-md text-on-surface-variant">
            Their login stops working right away and the record becomes read-only. Attendance, leave and payslips are kept. This cannot be undone here.
          </p>
          {notStarted ? <Alert tone="info">This employee starts on {formatDay(employee.join_date, DATE)}, so they cannot exit yet.</Alert>
            : <Field id="exit_date" label="Last working day" type="date" value={day} onChange={(e) => setDay(e.target.value)} required min={employee.join_date} max={today} />}
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions variant="danger" busy={busy || notStarted} label="Mark as exited" busyLabel={notStarted ? "Mark as exited" : "Saving…"} onCancel={onClose} />
      </form>
    </Modal>
  );
}
