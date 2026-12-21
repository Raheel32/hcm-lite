import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Card, DashboardSkeleton, LoadError, PageHeader } from "../../components/cards.jsx";
import { SelectField } from "../../components/forms.jsx";
import { Alert, Button, Field } from "../../components/ui.jsx";
import { toDay } from "../../lib/format.js";
import { BackLink, GENDERS } from "./shared.jsx";

export function RegisterEmployeePage() {
  const [created, setCreated] = useState(null);
  if (created) return <Registered result={created} onAnother={() => setCreated(null)} />;
  return (
    <div className="mx-auto max-w-4xl space-y-space-lg">
      <BackLink to="/employees">Employee directory</BackLink>
      <PageHeader title="Register employee" subtitle="This also creates the employee's login." />
      <EmployeeForm onSaved={setCreated} />
    </div>
  );
}

export function EditEmployeePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi(`/employees/${id}`);
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data || loading) return <DashboardSkeleton />;
  const profile = `/employees/${id}`;
  return (
    <div className="mx-auto max-w-4xl space-y-space-lg">
      <BackLink to={profile}>{data.full_name}</BackLink>
      <PageHeader title="Edit employee" subtitle={`${data.employee_code} · ${data.email}. The code and email cannot be changed.`} />
      {data.status === "exited" ? <Alert tone="info">This employee has exited, so the record is read-only.</Alert>
        : <EmployeeForm employee={data} onSaved={() => navigate(profile, { replace: true, state: { notice: "Changes saved." } })} />}
    </div>
  );
}

// One form for both: `employee` is set when editing
function EmployeeForm({ employee, onSaved }) {
  const departments = useApi("/departments");
  const designations = useApi("/designations");
  const [form, setForm] = useState({
    full_name: employee?.full_name ?? "",
    email: "",
    phone: employee?.phone ?? "",
    gender: employee?.gender ?? "",
    address: employee?.address ?? "",
    employee_code: "",
    department_id: employee ? String(employee.department.id) : "",
    designation_id: employee ? String(employee.designation.id) : "",
    join_date: employee?.join_date ?? toDay(new Date()),
    status: employee?.status ?? "probation",
    basic_salary: employee?.basic_salary ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bind = (key) => ({ id: key, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });

  const loadError = departments.error || designations.error;
  if (loadError) return <LoadError error={loadError} onRetry={() => { departments.reload(); designations.reload(); }} />;
  if (!departments.data || !designations.data) return <DashboardSkeleton />;

  const missing = [!departments.data.length && "a department", !designations.data.length && "a designation"].filter(Boolean);
  if (!employee && missing.length > 0) {
    return (
      <Alert tone="info" title={`Add ${missing.join(" and ")} first`}>
        Every employee needs both. The Admin adds them in <Link to="/organization" className="text-primary underline">Organization setup</Link>.
      </Alert>
    );
  }

  // An employee may still have a department that was made inactive later: keep it in their list
  const choices = (list, current) => [
    ...(current && !list.some((d) => d.id === current.id) ? [{ value: String(current.id), label: `${current.name} (inactive)` }] : []),
    ...list.map((d) => ({ value: String(d.id), label: d.name })),
  ];

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { email, employee_code, ...fields } = form;
    const body = {
      ...fields,
      phone: form.phone || null,
      address: form.address || null,
      gender: form.gender || null,
      department_id: Number(form.department_id),
      designation_id: Number(form.designation_id),
      basic_salary: Number(form.basic_salary),
      ...(employee ? {} : { email: email.trim(), employee_code: employee_code || null }),
    };
    try {
      onSaved(await api(employee ? `/employees/${employee.id}` : "/employees", { method: employee ? "PUT" : "POST", body }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const nextYear = new Date();
  nextYear.setDate(nextYear.getDate() + 364);

  return (
    <form onSubmit={save} className="space-y-space-lg">
      <Card title="Personal and contact">
        <div className="grid gap-space-md sm:grid-cols-2">
          <Field label="Full name" {...bind("full_name")} required minLength={2} maxLength={150} autoComplete="off" />
          <SelectField label="Gender (optional)" {...bind("gender")} placeholder="Not specified"
            options={Object.entries(GENDERS).map(([value, label]) => ({ value, label }))} />
          {!employee && <Field label="Work email" type="email" {...bind("email")} required autoComplete="off" hint="Used to sign in. It cannot be changed later." />}
          <Field label="Phone (optional)" type="tel" {...bind("phone")} maxLength={20} autoComplete="off" placeholder="+92 300 1234567" />
          <div className="sm:col-span-2"><Field label="Address (optional)" {...bind("address")} maxLength={300} autoComplete="off" /></div>
        </div>
      </Card>

      <Card title="Job and pay">
        <div className="grid gap-space-md sm:grid-cols-2">
          <SelectField label="Department" {...bind("department_id")} required placeholder="Choose a department" options={choices(departments.data, employee?.department)} />
          <SelectField label="Designation" {...bind("designation_id")} required placeholder="Choose a designation" options={choices(designations.data, employee?.designation)} />
          <Field label="Joining date" type="date" {...bind("join_date")} required min="2000-01-01" max={toDay(nextYear)} />
          <SelectField label="Status" {...bind("status")} options={[{ value: "probation", label: "Probation" }, { value: "active", label: "Active" }]} />
          <Field label="Basic salary per month (PKR)" type="number" {...bind("basic_salary")} required min={1} max={100000000} step="any" inputMode="decimal"
            hint="House rent and medical allowances are added on top." />
          {!employee && <Field label="Employee code (optional)" {...bind("employee_code")} maxLength={30} autoComplete="off" hint="Leave empty to get the next EMP number." />}
        </div>
      </Card>

      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-space-sm">
        <Link to={employee ? `/employees/${employee.id}` : "/employees"} className="inline-flex items-center rounded-lg border border-on-surface/15 bg-surface-container-lowest px-4 py-2.5 text-title-sm hover:bg-surface-container-low">Cancel</Link>
        <Button icon={employee ? undefined : "person_add"} disabled={busy}>{busy ? "Saving…" : employee ? "Save changes" : "Register employee"}</Button>
      </div>
    </form>
  );
}

// The temporary password exists only in this answer: the server keeps just a hash of it
function Registered({ result, onAnother }) {
  const { employee, temporary_password: password } = result;
  const [copied, setCopied] = useState(false);
  const navigate = useNavigate();

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch { /* clipboard blocked: the password can still be selected by hand */ }
  }

  return (
    <div className="mx-auto max-w-xl space-y-space-lg">
      <Alert tone="success" title={`${employee.full_name} is registered`}>Employee code {employee.employee_code}</Alert>
      <Card title="Login details" subtitle="Give these to the employee privately.">
        <dl className="space-y-space-md">
          <div>
            <dt className="text-body-sm text-on-surface-variant">Email</dt>
            <dd className="text-title-md [overflow-wrap:anywhere]">{employee.email}</dd>
          </div>
          <div>
            <dt className="text-body-sm text-on-surface-variant">Temporary password</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-space-sm">
              <code className="select-all rounded-lg bg-surface-container-low px-3 py-2 text-title-md [overflow-wrap:anywhere]">{password}</code>
              <Button variant="secondary" icon={copied ? "check_circle" : "content_copy"} onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
            </dd>
          </div>
        </dl>
        <div className="mt-space-lg">
          <Alert tone="warning">This password is shown only once. The employee must choose a new one when they first sign in. If it is lost, the Admin can reset it.</Alert>
        </div>
      </Card>
      <div className="flex flex-wrap gap-space-sm">
        <Button onClick={() => navigate(`/employees/${employee.id}`)}>Open profile</Button>
        <Button variant="secondary" onClick={onAnother}>Register another</Button>
      </div>
    </div>
  );
}
