import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/client.js";
import { useApi } from "../api/useApi.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Empty, LoadError, PageHeader, Pill } from "../components/cards.jsx";
import { CheckField, ConfirmDialog, IconButton, Modal, ModalActions, SearchBox, TD, TH } from "../components/forms.jsx";
import { Alert, Button, Field, Icon } from "../components/ui.jsx";
import { formatDay, plural } from "../lib/format.js";

// Departments, designations, leave types and holidays. The Admin edits them, HR can only look.
const TABS = {
  departments: {
    label: "Departments", one: "department", icon: "domain", path: "/departments",
    offHint: "Inactive departments cannot be chosen for new employees. People already in it stay there.",
  },
  designations: {
    label: "Designations", one: "designation", icon: "badge", path: "/designations",
    offHint: "Inactive designations cannot be chosen for new employees. People who have it keep it.",
  },
  leave: {
    label: "Leave types", one: "leave type", icon: "event_available", path: "/leave-types",
    offHint: "Employees can no longer request an inactive leave type.",
  },
  holidays: { label: "Holidays", one: "holiday", icon: "calendar_month", path: "/holidays" },
};

export default function OrganizationPage() {
  const canEdit = useAuth().user.role === "admin";
  const [params, setParams] = useSearchParams();
  const tab = Object.hasOwn(TABS, params.get("tab")) ? params.get("tab") : "departments";
  const [year, setYear] = useState(new Date().getFullYear());
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState(null); // { type: "form" | "delete", record }
  const [notice, setNotice] = useState("");

  const lists = {
    departments: useApi("/departments?include_inactive=true"),
    designations: useApi("/designations?include_inactive=true"),
    leave: useApi("/leave-types?include_inactive=true"),
    holidays: useApi(`/holidays?year=${year}`),
  };
  const config = TABS[tab];
  const list = lists[tab];
  const rows = (list.data ?? []).filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));

  function open(next) {
    setParams(next === "departments" ? {} : { tab: next }, { replace: true });
    setSearch("");
    setNotice("");
  }

  function done(message) {
    setDialog(null);
    setNotice(message);
    list.reload();
  }

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Organization setup" subtitle="Departments, designations, leave types and holidays used across the app.">
        {canEdit && <Button icon="add" onClick={() => { setNotice(""); setDialog({ type: "form", record: null }); }}>Add {config.one}</Button>}
      </PageHeader>
      {!canEdit && <Alert tone="info">You can view these lists. Only the Admin can change them.</Alert>}

      <div role="group" aria-label="Organization lists" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-container p-1.5 sm:flex">
        {Object.entries(TABS).map(([key, t]) => {
          const items = lists[key].data;
          return (
            <button key={key} type="button" aria-pressed={key === tab} onClick={() => open(key)}
              className={`flex items-center gap-2 rounded-lg px-2 py-2 sm:px-4 text-title-sm transition-colors ${key === tab ? "bg-surface-container-lowest text-primary shadow-sm" : "text-on-surface-variant hover:bg-surface-container-high"}`}>
              <Icon name={t.icon} className="text-[20px]" />
              {t.label}
              {items && <span className="tabular rounded-full bg-surface-container-high px-2 py-0.5 text-label-sm">{items.filter((i) => i.is_active !== false).length}</span>}
            </button>
          );
        })}
      </div>

      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}

      {list.error ? <LoadError error={list.error} onRetry={list.reload} /> : (
        <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={list.loading}>
          <div className="flex flex-wrap items-center justify-between gap-space-sm p-space-md">
            <SearchBox label={`Search ${config.label.toLowerCase()}`} value={search} onChange={setSearch} className="w-full sm:w-72" />
            {tab === "holidays" && (
              <div className="flex items-center gap-1">
                <IconButton icon="chevron_left" label="Previous year" disabled={year <= 2000} onClick={() => setYear(year - 1)} />
                <span className="tabular text-title-md text-on-surface">{year}</span>
                <IconButton icon="chevron_right" label="Next year" disabled={year >= 2100} onClick={() => setYear(year + 1)} />
              </div>
            )}
          </div>
          {!list.data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
            : rows.length === 0 ? (
              <Empty icon={config.icon} title={search ? "No matches" : `No ${config.label.toLowerCase()} ${tab === "holidays" ? `in ${year}` : "yet"}`}>
                {search ? "Try another name." : canEdit ? `Add the first ${config.one} to get started.` : "The Admin adds them here."}
              </Empty>
            ) : (
              <Table tab={tab} rows={rows} canEdit={canEdit} onOpen={(type, record) => { setNotice(""); setDialog({ type, record }); }} />
            )}
        </section>
      )}

      {dialog?.type === "form" && <RecordForm tab={tab} record={dialog.record} year={year} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.type === "delete" && <DeleteHoliday holiday={dialog.record} onClose={() => setDialog(null)} onDeleted={done} />}
    </div>
  );
}

function Table({ tab, rows, canEdit, onOpen }) {
  const isHoliday = tab === "holidays";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-body-md">
        <thead className="bg-surface-container-low">
          <tr>
            {isHoliday && <th className={TH}>Date</th>}
            <th className={TH}>Name</th>
            {tab === "leave" && <><th className={TH}>Yearly quota</th><th className={TH}>Pay</th></>}
            {!isHoliday && <th className={TH}>Status</th>}
            {canEdit && <th className={`${TH} text-right`}><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-surface-container hover:bg-surface-container-low/60">
              {isHoliday && (
                <td className={`${TD} whitespace-nowrap`}>
                  <span className="text-title-sm text-on-surface">{formatDay(r.date)}</span>{" "}
                  <span className="text-on-surface-variant">{formatDay(r.date, { weekday: "short" })}</span>
                </td>
              )}
              <td className={`${TD} text-title-sm text-on-surface [overflow-wrap:anywhere]`}>{r.name}</td>
              {tab === "leave" && (
                <>
                  <td className={`${TD} tabular whitespace-nowrap`}>{r.is_unlimited ? "No limit" : plural(r.yearly_quota, "day")}</td>
                  <td className={TD}><Pill tone={r.is_paid ? "teal" : "amber"}>{r.is_paid ? "Paid" : "Unpaid"}</Pill></td>
                </>
              )}
              {!isHoliday && <td className={TD}><Pill tone={r.is_active ? "teal" : "blue"}>{r.is_active ? "Active" : "Inactive"}</Pill></td>}
              {canEdit && (
                <td className={`${TD} whitespace-nowrap py-1.5 text-right`}>
                  <IconButton icon="edit" label={`Edit ${r.name}`} onClick={() => onOpen("form", r)} />
                  {isHoliday && <IconButton icon="delete" danger label={`Delete ${r.name}`} onClick={() => onOpen("delete", r)} />}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecordForm({ tab, record, year, onClose, onSaved }) {
  const config = TABS[tab];
  const [form, setForm] = useState({
    name: record?.name ?? "",
    date: record?.date ?? "",
    unlimited: record?.is_unlimited ?? false,
    quota: record?.yearly_quota ?? "",
    paid: record?.is_paid ?? true,
    active: record?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = { name: form.name };
    if (tab === "holidays") body.date = form.date;
    if (tab === "leave") Object.assign(body, { yearly_quota: form.unlimited ? null : Number(form.quota), is_paid: form.paid });
    if (record && tab !== "holidays") body.is_active = form.active;
    try {
      const saved = await api(record ? `${config.path}/${record.id}` : config.path, { method: record ? "PUT" : "POST", body });
      const elsewhere = saved.date && Number(saved.date.slice(0, 4)) !== year;
      onSaved(`${saved.name} was ${record ? "saved" : "added"}${elsewhere ? ` in ${saved.date.slice(0, 4)}` : ""}.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={record ? `Edit ${record.name}` : `Add ${config.one}`} subtitle="The change is recorded in the audit log." icon={config.icon} onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <Field id="name" label="Name" value={form.name} onChange={set("name")} required minLength={2} maxLength={100} autoComplete="off" />
          {tab === "holidays" && <Field id="date" label="Date" type="date" value={form.date} onChange={set("date")} required min="2000-01-01" max="2100-12-31" />}
          {tab === "leave" && (
            <>
              <CheckField label="No yearly limit" hint="Leave this off to set a number of days." checked={form.unlimited} onChange={set("unlimited")} />
              {!form.unlimited && (
                <Field id="quota" label="Days per year" type="number" min={0} max={366} step={1} value={form.quota} onChange={set("quota")} required
                  hint={record ? "A new number changes every employee's balance right away." : undefined} />
              )}
              <CheckField label="Paid leave" hint="Unpaid leave is deducted in payroll." checked={form.paid} onChange={set("paid")} />
            </>
          )}
          {record && tab !== "holidays" && <CheckField label="Active" hint={config.offHint} checked={form.active} onChange={set("active")} />}
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label={record ? "Save changes" : `Add ${config.one}`} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function DeleteHoliday({ holiday, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(`/holidays/${holiday.id}`, { method: "DELETE" });
      onDeleted(`${holiday.name} was deleted.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog title={`Delete ${holiday.name}?`} label="Delete holiday" busyLabel="Deleting…" busy={busy} error={error} onConfirm={remove} onClose={onClose}>
      {formatDay(holiday.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} becomes a normal day again in attendance, new leave requests and payroll drafts. Finalized payroll does not change.
    </ConfirmDialog>
  );
}
