import { useEffect, useState } from "react";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Empty, LoadError, Pill } from "../../components/cards.jsx";
import { ConfirmDialog, IconButton, Modal, ModalActions, SelectField, TD, TH } from "../../components/forms.jsx";
import { Alert, Button, Field, Icon } from "../../components/ui.jsx";
import { formatMonth, parseDay, toDay } from "../../lib/format.js";
import { money } from "./shared.jsx";
import { t } from "../../i18n/index.js";

export const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: new Date(2000, i, 1).toLocaleDateString("en-GB", { month: "long" }) }));
const thisMonth = () => toDay(new Date()).slice(0, 7);
const shift = (period, by) => {
  const d = parseDay(`${period}-01`);
  return toDay(new Date(d.getFullYear(), d.getMonth() + by, 1)).slice(0, 7);
};

function Person({ employee }) {
  return (
    <>
      <span className="block text-title-sm text-on-surface [overflow-wrap:anywhere]">{employee.full_name}</span>
      <span className="block text-body-sm text-on-surface-variant">{employee.employee_code}</span>
    </>
  );
}

// Find one current employee by typing a part of the name or code
function EmployeePicker({ value, onChange }) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, error } = useApi(`/employees?limit=6${search ? `&search=${encodeURIComponent(search)}` : ""}`);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-space-sm rounded-lg bg-surface-container-low px-space-md py-2.5">
        <span className="min-w-0"><Person employee={value} /></span>
        <Button type="button" variant="ghost" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  const people = (data?.items ?? []).filter((e) => e.status !== "exited");
  return (
    <div className="space-y-2">
      <Field id="find" label="Employee" icon="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a name or code" autoComplete="off" maxLength={100}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (people.length === 1) onChange(people[0]); } }} />
      {error && <Alert>{error.message}</Alert>}
      <ul className="overflow-hidden rounded-lg border border-on-surface/10">
        {people.map((e) => (
          <li key={e.id} className="border-b border-surface-container last:border-0">
            <button type="button" onClick={() => onChange(e)} className="w-full px-space-md py-2 text-start hover:bg-surface-container-low"><Person employee={e} /></button>
          </li>
        ))}
        {data && people.length === 0 && <li className="px-space-md py-3 text-body-md text-on-surface-variant">No current employee matches.</li>}
      </ul>
    </div>
  );
}

function MonthFields({ form, setForm, label }) {
  const now = new Date().getFullYear();
  const years = [now - 1, now, now + 1].map((y) => ({ value: String(y), label: String(y) }));
  return (
    <div className="grid gap-space-md sm:grid-cols-2">
      <SelectField id="month" label={label} value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} options={MONTHS} />
      <SelectField id="year" label="Year" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} options={years} />
    </div>
  );
}

// ---------- bonuses and one-time deductions ----------

export function Adjustments({ isHr }) {
  const [period, setPeriod] = useState(thisMonth());
  const [dialog, setDialog] = useState(null); // "add" | an item to remove
  const [notice, setNotice] = useState("");
  const [year, month] = period.split("-").map(Number);
  const { data, error, loading, reload } = useApi(`/payroll/adjustments?year=${year}&month=${month}`);
  const locked = data?.run_status === "finalized";

  function done(message, saved) {
    setDialog(null);
    if (saved) setPeriod(saved.period);
    setNotice(message);
    reload();
  }

  return (
    <div className="space-y-space-lg">
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      {data?.run_status === "draft" && data.items.length > 0 && <Alert tone="info">{formatMonth(period)} already has a draft. {isHr ? "Recalculate it" : "HR recalculates it"} after every change here.</Alert>}
      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-space-sm p-space-md">
          <div className="flex items-center gap-1">
            <IconButton icon="chevron_left" label="Previous month" onClick={() => setPeriod(shift(period, -1))} />
            <h2 className="min-w-36 text-center text-title-md text-on-surface">{formatMonth(period)}</h2>
            <IconButton icon="chevron_right" label="Next month" onClick={() => setPeriod(shift(period, 1))} />
            {locked && <Pill tone="teal">Finalized</Pill>}
          </div>
          {isHr && !locked && <Button icon="add" onClick={() => { setNotice(""); setDialog("add"); }}>Add bonus or deduction</Button>}
        </div>
        {error ? <LoadError error={error} onRetry={reload} />
          : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
          : data.items.length === 0 ? <Empty icon="payments" title="Nothing this month">Bonuses and one-time deductions for {formatMonth(period)} appear here.</Empty> : (
            <table className="tabular w-full text-body-md">
              <thead className="bg-surface-container-low">
                <tr><th className={TH}>Employee</th><th className={`${TH} hidden sm:table-cell`}>For</th><th className={`${TH} text-end`}>Amount</th>{isHr && !locked && <th className={`${TH} w-16`}><span className="sr-only">Actions</span></th>}</tr>
              </thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={i.id} className="border-t border-surface-container">
                    <td className={TD}><Person employee={i.employee} /><span className="block text-body-sm text-on-surface-variant sm:hidden">{i.title}</span></td>
                    <td className={`${TD} hidden [overflow-wrap:anywhere] sm:table-cell`}>{i.title}</td>
                    <td className={`${TD} text-end`}>
                      <span className="block whitespace-nowrap text-title-sm text-on-surface">{i.kind === "bonus" ? "+" : "−"} {money(i.amount)}</span>
                      <Pill tone={i.kind === "bonus" ? "teal" : "amber"}>{i.kind === "bonus" ? "Bonus" : "Deduction"}</Pill>
                    </td>
                    {isHr && !locked && <td className={`${TD} text-end`}><IconButton icon="delete" danger label={`Remove ${i.title} of ${i.employee.full_name}`} onClick={() => { setNotice(""); setDialog(i); }} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>
      {dialog === "add" && <AddAdjustment period={period} onClose={() => setDialog(null)} onSaved={(i) => done(`${i.title} for ${i.employee.full_name} was added to ${formatMonth(i.period)}.`, i)} />}
      {dialog?.id && <RemoveAdjustment item={dialog} onClose={() => setDialog(null)} onRemoved={() => done(`${dialog.title} of ${dialog.employee.full_name} was removed.`)} />}
    </div>
  );
}

function AddAdjustment({ period, onClose, onSaved }) {
  const [employee, setEmployee] = useState(null);
  const [form, setForm] = useState({ kind: "bonus", title: "", amount: "", year: period.slice(0, 4), month: String(Number(period.slice(5))) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bind = (key) => ({ id: key, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });

  async function save(e) {
    e.preventDefault();
    if (!employee) { setError("Choose an employee."); return; }
    setBusy(true);
    setError("");
    try {
      onSaved(await api("/payroll/adjustments", { method: "POST", body: { employee_id: employee.id, kind: form.kind, title: form.title, amount: Number(form.amount), year: Number(form.year), month: Number(form.month) } }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Add bonus or deduction" subtitle="It counts once, in the payroll month you choose." icon="payments" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <EmployeePicker value={employee} onChange={setEmployee} />
          <SelectField label="Type" {...bind("kind")} options={[{ value: "bonus", label: "Bonus (added to the pay)" }, { value: "deduction", label: "Deduction (taken from the pay)" }]}
            hint={form.kind === "bonus" ? "A bonus is taxed in the same month." : "It never takes more than the pay of that month."} />
          <Field label="For" {...bind("title")} required minLength={2} maxLength={100} autoComplete="off" placeholder={form.kind === "bonus" ? "Eid bonus" : "Lost access card"} hint="The employee sees this on the payslip." />
          <Field label="Amount (PKR)" type="number" min={1} max={100000000} step="0.01" inputMode="decimal" {...bind("amount")} required />
          <MonthFields form={form} setForm={setForm} label="Payroll month" />
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Add" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function RemoveAdjustment({ item, onClose, onRemoved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(`/payroll/adjustments/${item.id}`, { method: "DELETE" });
      onRemoved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title={`Remove ${item.title}?`} label="Remove" busyLabel="Removing…" busy={busy} error={error} onConfirm={remove} onClose={onClose}>
      {money(item.amount)} for {item.employee.full_name} no longer counts in {formatMonth(item.period)}.
    </ConfirmDialog>
  );
}

// ---------- loans ----------

const LOAN_STATUS = { active: ["amber", "Active"], paid: ["teal", "Paid back"], closed: ["blue", "Ended"] };

export function LoanProgress({ loan }) {
  const [tone, label] = LOAN_STATUS[loan.status];
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-space-sm">
        <span className="text-title-sm text-on-surface [overflow-wrap:anywhere]">{loan.title}</span>
        <Pill tone={tone}>{label}</Pill>
      </div>
      <div role="progressbar" aria-label={t("Paid back of {loan}", { loan: loan.title })} aria-valuemin={0} aria-valuemax={loan.amount} aria-valuenow={loan.repaid} className="h-2 overflow-hidden rounded-full bg-surface-container-high">
        <div className="h-full rounded-full bg-primary-container" style={{ width: `${(loan.repaid / loan.amount) * 100}%` }} />
      </div>
      <p className="tabular text-body-sm text-on-surface-variant">
        {t("{repaid} of {amount} paid back.", { repaid: money(loan.repaid), amount: money(loan.amount) })}{" "}
        {loan.status === "active" && t("{amount} a month from {month}.", { amount: money(loan.installment), month: formatMonth(loan.starts_on.slice(0, 7)) })}
        {loan.status === "closed" && t("Ended by HR: {note}", { note: loan.closed_note })}
      </p>
    </div>
  );
}

export function Loans({ isHr }) {
  const [dialog, setDialog] = useState(null); // "add" | { type, loan }
  const [notice, setNotice] = useState("");
  const { data, error, loading, reload } = useApi("/payroll/loans");
  const done = (message) => { setDialog(null); setNotice(message); reload(); };

  return (
    <div className="space-y-space-lg">
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-space-sm p-space-md">
          <p className="max-w-xl text-body-md text-on-surface-variant">Payroll takes one installment a month until a loan is paid back. The balance goes down when the Admin finalizes a month.</p>
          {isHr && <Button icon="add" onClick={() => { setNotice(""); setDialog("add"); }}>Add loan</Button>}
        </div>
        {error ? <LoadError error={error} onRetry={reload} />
          : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
          : data.items.length === 0 ? <Empty icon="wallet" title="No loans yet">{isHr ? "Add one when the company lends money to an employee." : "HR adds them here."}</Empty> : (
            <ul>
              {data.items.map((l) => (
                <li key={l.id} className="grid items-center gap-space-md border-t border-surface-container p-space-md md:grid-cols-[14rem_1fr_auto]">
                  <div className="min-w-0"><Person employee={l.employee} /></div>
                  <LoanProgress loan={l} />
                  {isHr && l.status === "active" ? (
                    <div className="flex gap-1 md:w-24 md:justify-end">
                      <IconButton icon="edit" label={`Change the installment of ${l.title}, ${l.employee.full_name}`} onClick={() => { setNotice(""); setDialog({ type: "edit", loan: l }); }} />
                      <IconButton icon="close" danger label={`End ${l.title}, ${l.employee.full_name}`} onClick={() => { setNotice(""); setDialog({ type: "close", loan: l }); }} />
                    </div>
                  ) : <span className="hidden md:block md:w-24" />}
                </li>
              ))}
            </ul>
          )}
      </section>
      {dialog === "add" && <AddLoan onClose={() => setDialog(null)} onSaved={(l) => done(`The loan ${l.title} for ${l.employee.full_name} was added.`)} />}
      {dialog?.type === "edit" && <EditLoan loan={dialog.loan} onClose={() => setDialog(null)} onSaved={() => done("The installment was changed.")} />}
      {dialog?.type === "close" && <EndLoan loan={dialog.loan} onClose={() => setDialog(null)} onSaved={() => done("The loan was ended. Payroll takes nothing more for it.")} />}
    </div>
  );
}

function AddLoan({ onClose, onSaved }) {
  const now = thisMonth();
  const [employee, setEmployee] = useState(null);
  const [form, setForm] = useState({ title: "", amount: "", installment: "", year: now.slice(0, 4), month: String(Number(now.slice(5))) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bind = (key) => ({ id: key, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const [amount, installment] = [Number(form.amount), Number(form.installment)];
  const months = amount > 0 && installment > 0 && installment <= amount ? Math.ceil(amount / installment) : 0;

  async function save(e) {
    e.preventDefault();
    if (!employee) { setError("Choose an employee."); return; }
    setBusy(true);
    setError("");
    try {
      onSaved(await api("/payroll/loans", { method: "POST", body: { employee_id: employee.id, title: form.title, amount, installment, year: Number(form.year), month: Number(form.month) } }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Add loan" subtitle="Pay the loan out yourself. Payroll only takes it back." icon="wallet" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <EmployeePicker value={employee} onChange={setEmployee} />
          <Field label="For" {...bind("title")} required minLength={2} maxLength={100} autoComplete="off" placeholder="Motorbike loan" hint="The employee sees this on the payslip." />
          <div className="grid gap-space-md sm:grid-cols-2">
            <Field label="Loan amount (PKR)" type="number" min={1} max={100000000} step="0.01" inputMode="decimal" {...bind("amount")} required />
            <Field label="Each month (PKR)" type="number" min={1} max={form.amount || 100000000} step="0.01" inputMode="decimal" {...bind("installment")} required hint={months ? `Paid back in ${months} ${months === 1 ? "month" : "months"}.` : undefined} />
          </div>
          <MonthFields form={form} setForm={setForm} label="First payroll month" />
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Add loan" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function EditLoan({ loan, onClose, onSaved }) {
  const [value, setValue] = useState(String(loan.installment));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/payroll/loans/${loan.id}`, { method: "PUT", body: { installment: Number(value) } });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Change the installment" subtitle={`${loan.title}, ${loan.employee.full_name}`} icon="edit" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <Field id="installment" label="Each month (PKR)" type="number" min={1} max={loan.amount} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} required
            hint={`${money(loan.balance)} is still open. Enter that amount to take everything in the next payroll, for example when someone leaves.`} />
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Save" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function EndLoan({ loan, onClose, onSaved }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/payroll/loans/${loan.id}/close`, { method: "POST", body: { note } });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="End this loan?" subtitle={`${loan.title}, ${loan.employee.full_name}`} icon="wallet" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <p className="text-body-md text-on-surface-variant">Payroll stops taking installments, although {money(loan.balance)} is still open. This cannot be undone.</p>
          <Field id="note" label="Reason" value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} maxLength={200} placeholder="Paid back in cash" autoComplete="off" hint="The employee sees this reason." />
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} variant="danger" label="End loan" onCancel={onClose} />
      </form>
    </Modal>
  );
}

export function PayrollTabs({ tab, onChange }) {
  const tabs = [["runs", "Months", "calendar_month"], ["extras", "Bonuses and deductions", "payments"], ["loans", "Loans", "wallet"]];
  return (
    <div role="group" aria-label="Payroll views" className="flex flex-wrap gap-1 rounded-xl bg-surface-container p-1.5">
      {tabs.map(([key, label, icon]) => (
        <button key={key} type="button" aria-pressed={key === tab} onClick={() => onChange(key)}
          className={`flex items-center gap-2 rounded-lg px-2 py-2 text-title-sm transition-colors sm:px-4 ${key === tab ? "bg-surface-container-lowest text-primary shadow-sm" : "text-on-surface-variant hover:bg-surface-container-high"}`}>
          <Icon name={icon} className="text-[20px]" /> {label}
        </button>
      ))}
    </div>
  );
}
