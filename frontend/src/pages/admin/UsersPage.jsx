import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Empty, KpiCard, LoadError, PageHeader, Pill, Select } from "../../components/cards.jsx";
import { ConfirmDialog, Modal, ModalActions, Pager, SearchBox, TD, TH } from "../../components/forms.jsx";
import { ROLE_CHIP, ROLE_LABEL } from "../../components/nav.js";
import { Alert, Button, Field } from "../../components/ui.jsx";
import { formatDay, formatNumber, toDay } from "../../lib/format.js";

const LIMIT = 20;

// Every login. The Admin adds HR logins here; employee logins come from registering employees.
export default function UsersPage() {
  const me = useAuth().user;
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [state, setState] = useState("");
  const [offset, setOffset] = useState(0);
  const [dialog, setDialog] = useState(null); // { type: "add" | "reset" | "toggle" | "password", user, ... }
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(text.trim()); setOffset(0); }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const query = new URLSearchParams({ limit: LIMIT, offset, v: version });
  if (search) query.set("search", search);
  if (role) query.set("role", role);
  if (state) query.set("is_active", state);
  const { data, error, loading, reload } = useApi(`/users?${query}`);

  function done(message, next = null) {
    setNotice(message);
    setDialog(next);
    setVersion((v) => v + 1);
  }

  return (
    <div className="space-y-space-lg">
      <PageHeader title="User access" subtitle="Sign-in accounts for everyone. Employee logins are created when HR registers an employee.">
        <Button icon="person_add" onClick={() => { setNotice(""); setDialog({ type: "add" }); }}>Add HR login</Button>
      </PageHeader>
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      <Counts version={version} />

      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
        <div className="flex flex-wrap items-center gap-space-sm p-space-md">
          <SearchBox label="Search email" value={text} onChange={setText} className="w-full sm:w-72" />
          <Select label="Role" icon="admin_panel_settings" value={role} onChange={(v) => { setRole(v); setOffset(0); }}
            options={[{ value: "", label: "All roles" }, { value: "admin", label: "Admin" }, { value: "hr", label: "HR" }, { value: "employee", label: "Employee" }]} />
          <Select label="Status" icon="lock" value={state} onChange={(v) => { setState(v); setOffset(0); }}
            options={[{ value: "", label: "Any status" }, { value: "true", label: "Active" }, { value: "false", label: "Deactivated" }]} />
        </div>
        {error ? <LoadError error={error} onRetry={reload} />
          : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
          : data.items.length === 0 ? <Empty icon="search" title="No matches">Try another email or clear a filter.</Empty> : (
            <>
              <table className="w-full table-fixed text-body-md md:table-auto">
                <thead className="bg-surface-container-low">
                  <tr>
                    <th className={TH}>Login</th>
                    <th className={`${TH} hidden md:table-cell`}>Status</th>
                    <th className={`${TH} hidden lg:table-cell`}>Created</th>
                    <th className={`${TH} w-36 text-right sm:w-auto`}><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((u) => (
                    <tr key={u.id} className="border-t border-surface-container hover:bg-surface-container-low/60">
                      <td className={TD}>
                        <span className="block text-title-sm text-on-surface [overflow-wrap:anywhere]">{u.email}{u.id === me.id && <span className="text-on-surface-variant"> (you)</span>}</span>
                        <span className="mt-1 flex flex-wrap gap-1">
                          <span className={`rounded-full px-2.5 py-0.5 text-label-sm ${ROLE_CHIP[u.role]}`}>{ROLE_LABEL[u.role]}</span>
                          <span className="md:hidden"><Status user={u} /></span>
                        </span>
                      </td>
                      <td className={`${TD} hidden md:table-cell`}><Status user={u} /></td>
                      <td className={`${TD} tabular hidden lg:table-cell`}>{u.created_at ? formatDay(toDay(new Date(u.created_at)), { day: "numeric", month: "short", year: "numeric" }) : "–"}</td>
                      <td className={`${TD} py-2 text-right`}>
                        {u.role === "admin" ? <span className="text-body-sm text-on-surface-variant">Protected</span> : (
                          <span className="inline-flex flex-wrap justify-end gap-space-sm">
                            <Button variant="secondary" onClick={() => { setNotice(""); setDialog({ type: "reset", user: u }); }}>Reset<span className="hidden sm:inline">&nbsp;password</span></Button>
                            <Button variant="secondary" onClick={() => { setNotice(""); setDialog({ type: "toggle", user: u }); }}>{u.is_active ? "Deactivate" : "Activate"}</Button>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager offset={offset} limit={LIMIT} total={data.total} noun="login" onChange={setOffset} />
            </>
          )}
      </section>

      {dialog?.type === "add" && <AddHr onClose={() => setDialog(null)} onCreated={(res) => done(`HR login ${res.user.email} was created.`, { type: "password", email: res.user.email, password: res.temporary_password })} />}
      {dialog?.type === "reset" && <Reset user={dialog.user} onClose={() => setDialog(null)} onDone={(res) => done(`The password of ${res.email} was reset.`, { type: "password", email: res.email, password: res.temporary_password })} />}
      {dialog?.type === "toggle" && <Toggle user={dialog.user} onClose={() => setDialog(null)} onDone={(u) => done(`${u.email} was ${u.is_active ? "activated" : "deactivated"}.`)} />}
      {dialog?.type === "password" && <TempPassword email={dialog.email} password={dialog.password} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Status({ user }) {
  if (!user.is_active) return <Pill tone="red">Deactivated</Pill>;
  if (user.must_change_password) return <Pill tone="amber">Temporary password</Pill>;
  return <Pill tone="teal">Active</Pill>;
}

function Counts({ version }) {
  const all = useApi(`/users?limit=1&v=${version}`).data?.total;
  const hr = useApi(`/users?limit=1&role=hr&v=${version}`).data?.total;
  const employees = useApi(`/users?limit=1&role=employee&v=${version}`).data?.total;
  const off = useApi(`/users?limit=1&is_active=false&v=${version}`).data?.total;
  const show = (n) => (n === undefined ? "–" : formatNumber(n));
  return (
    <div className="grid grid-cols-2 gap-space-md xl:grid-cols-4 xl:gap-space-lg">
      <KpiCard label="All logins" icon="key" value={show(all)} note="Admin, HR and employees" />
      <KpiCard label="HR" icon="admin_panel_settings" tone="blue" value={show(hr)} note="Manage people and payroll drafts" />
      <KpiCard label="Employees" icon="group" tone="purple" value={show(employees)} note="Self-service only" />
      <KpiCard label="Deactivated" icon="lock" tone={off ? "red" : "amber"} value={show(off)} note="Cannot sign in" />
    </div>
  );
}

function AddHr({ onClose, onCreated }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onCreated(await api("/users", { method: "POST", body: { email: email.trim() } }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Add HR login" subtitle="HR manages employees, attendance, leave and payroll drafts." icon="person_add" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <Field id="email" label="Work email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" />
          <p className="text-body-md text-on-surface-variant">A temporary password is shown next. For a new employee, use <Link to="/employees" className="text-primary underline">the employee directory</Link> instead.</p>
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Create login" busyLabel="Creating…" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function Reset({ user, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      onDone(await api(`/users/${user.id}/reset-password`, { method: "POST" }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title={`Reset the password of ${user.email}?`} label="Reset password" busyLabel="Resetting…" busy={busy} error={error} onConfirm={confirm} onClose={onClose}>
      They are signed out everywhere and must choose a new password with the temporary one you give them.
    </ConfirmDialog>
  );
}

function Toggle({ user, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const off = user.is_active;
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      onDone(await api(`/users/${user.id}/${off ? "deactivate" : "activate"}`, { method: "POST" }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title={`${off ? "Deactivate" : "Activate"} ${user.email}?`} label={off ? "Deactivate" : "Activate"} busyLabel="Saving…" busy={busy} error={error} onConfirm={confirm} onClose={onClose}>
      {off ? "They are signed out right away and cannot sign in until you activate the login again. Their records stay." : "They can sign in again with their current password."}
      {!off && user.role === "employee" && " If this person has left the company, keep the login off."}
    </ConfirmDialog>
  );
}

// The server keeps only a hash, so this is the one time the password can be seen
function TempPassword({ email, password, onClose }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch { /* clipboard blocked: the text can still be selected */ }
  }
  return (
    <Modal title="Temporary password" subtitle={email} icon="key" onClose={onClose}>
      <div className="space-y-space-md p-space-lg">
        <div className="flex flex-wrap items-center gap-space-sm">
          <code className="select-all rounded-lg bg-surface-container-low px-3 py-2 text-title-md [overflow-wrap:anywhere]">{password}</code>
          <Button variant="secondary" icon={copied ? "check_circle" : "content_copy"} onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
        </div>
        <Alert tone="warning">Shown only once. Give it to the person privately. They choose their own password when they sign in.</Alert>
      </div>
      <div className="flex justify-end bg-surface-container-low px-space-lg py-space-md">
        <Button type="button" data-cancel onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
