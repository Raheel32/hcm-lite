import { useState } from "react";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Card, Pill } from "../../components/cards.jsx";
import { CheckField, ConfirmDialog, IconButton, Modal, ModalActions, SelectField } from "../../components/forms.jsx";
import { Alert, Button, Field } from "../../components/ui.jsx";
import { formatMonth, formatNumber } from "../../lib/format.js";
import { MONTHS } from "../payroll/ExtrasTabs.jsx";

const RECALCULATE = "Payroll drafts must be recalculated. Finalized months do not change.";

export function LatePenaltyCard() {
  const { data, error, reload } = useApi("/settings/late-penalty");
  const [notice, setNotice] = useState("");
  return (
    <Card title="Late penalty" subtitle="Take pay for repeated late arrivals. Off by default.">
      {error && <Alert>{error.message}</Alert>}
      {notice && <div className="mb-space-md"><Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert></div>}
      {data && <LateForm key={JSON.stringify(data)} saved={data} onChange={() => setNotice("")} onSaved={() => { setNotice(`Saved. ${RECALCULATE}`); reload(); }} />}
    </Card>
  );
}

function LateForm({ saved, onChange, onSaved }) {
  const [form, setForm] = useState({ on: saved.late_penalty_enabled, lates: String(saved.lates_per_penalty), days: String(saved.penalty_days) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch) => { setForm({ ...form, ...patch }); onChange(); };
  const cost = form.days === "1" ? "a full day" : "half a day";

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/settings/late-penalty", { method: "PUT", body: { late_penalty_enabled: form.on, lates_per_penalty: Number(form.lates), penalty_days: Number(form.days) } });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-space-md">
      <CheckField label="Use the late penalty" checked={form.on} onChange={(e) => set({ on: e.target.checked })}
        hint={form.on ? `Every ${form.lates || "…"} late arrivals in a month cost ${cost} of pay. A late half day is not counted again.` : "Late arrivals are recorded, but cost nothing."} />
      {form.on && (
        <div className="grid gap-space-md sm:grid-cols-2">
          <Field id="lates" label="Late arrivals" type="number" min={1} max={31} step={1} value={form.lates} onChange={(e) => set({ lates: e.target.value })} required />
          <SelectField id="days" label="Cost" value={form.days} onChange={(e) => set({ days: e.target.value })} options={[{ value: "0.5", label: "Half a day" }, { value: "1", label: "A full day" }]} />
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end"><Button variant="secondary" disabled={busy}>{busy ? "Saving…" : "Save late penalty"}</Button></div>
    </form>
  );
}

// ---------- income tax ----------

export function TaxCard() {
  const { data, error, reload } = useApi("/settings/tax-tables");
  const [dialog, setDialog] = useState(null); // { type: "form" | "delete", table? }
  const [notice, setNotice] = useState("");
  const done = (message) => { setDialog(null); setNotice(message); reload(); };
  const name = (t) => (t.starts_on ? `From ${formatMonth(t.starts_on.slice(0, 7))}` : "Starting table");
  const current = data && (data.items.find((t) => t.id === data.current_id) ?? data.standard);

  return (
    <Card title="Income tax" subtitle="Add a new table when the rates change. Each payroll month uses the newest table that has started."
      action={data && <Button type="button" variant="secondary" icon="add" className="shrink-0 whitespace-nowrap" onClick={() => { setNotice(""); setDialog({ type: "form" }); }}>New table</Button>}>
      {error && <Alert>{error.message}</Alert>}
      {notice && <div className="mb-space-md"><Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert></div>}
      {data && (
        <div className="space-y-space-md">
          {[...data.items, data.standard].map((t) => (
            <details key={t.id ?? "standard"} open={t === current} className="rounded-lg border border-on-surface/10">
              <summary className="cursor-pointer px-space-md py-3 text-title-sm text-on-surface">
                {name(t)} {t === current && <span className="ml-2"><Pill tone="teal">In use now</Pill></span>}
              </summary>
              <div className="space-y-space-sm px-space-md pb-space-md">
                <Bands bands={t.bands} />
                {t.id ? (
                  <div className="flex justify-end gap-1">
                    <IconButton icon="edit" label={`Edit the table ${name(t).toLowerCase()}`} onClick={() => { setNotice(""); setDialog({ type: "form", table: t }); }} />
                    <IconButton icon="delete" danger label={`Delete the table ${name(t).toLowerCase()}`} onClick={() => { setNotice(""); setDialog({ type: "delete", table: t }); }} />
                  </div>
                ) : <p className="text-body-sm text-on-surface-variant">Used for months before your first own table.</p>}
              </div>
            </details>
          ))}
        </div>
      )}
      {dialog?.type === "form" && <TaxForm table={dialog.table} start={current} onClose={() => setDialog(null)} onSaved={() => done(`The tax table was saved. ${RECALCULATE}`)} />}
      {dialog?.type === "delete" && <DeleteTable table={dialog.table} title={name(dialog.table)} onClose={() => setDialog(null)} onDeleted={() => done(`The tax table was deleted. ${RECALCULATE}`)} />}
    </Card>
  );
}

function Bands({ bands }) {
  return (
    <table className="tabular w-full text-body-md">
      <thead><tr className="text-left text-label-sm uppercase tracking-wider text-on-surface-variant"><th className="py-2">Yearly income (PKR)</th><th className="py-2 text-right">Tax</th></tr></thead>
      <tbody>
        {bands.map((b) => (
          <tr key={b.from_amount} className="border-t border-surface-container">
            <td className="py-2 pr-2">{b.up_to === null ? `Above ${formatNumber(b.from_amount)}` : `${formatNumber(b.from_amount)} to ${formatNumber(b.up_to)}`}</td>
            <td className="py-2 text-right">{b.base_tax > 0 && `${formatNumber(b.base_tax)} + `}{b.rate}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TaxForm({ table, start, onClose, onSaved }) {
  const now = new Date();
  const month = table?.starts_on ?? `${now.getFullYear()}-07-01`; // the tax year starts in July
  const [when, setWhen] = useState({ year: month.slice(0, 4), month: String(Number(month.slice(5, 7))) });
  const [bands, setBands] = useState((table ?? start).bands.map((b, i) => ({ key: i, up_to: b.up_to === null ? "" : String(b.up_to), rate: String(b.rate) })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = (key, patch) => setBands(bands.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  const add = () => setBands([...bands.slice(0, -1), { key: Math.max(...bands.map((b) => b.key)) + 1, up_to: "", rate: "" }, bands.at(-1)]);
  const years = Array.from(new Set([Number(when.year), now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1])).sort().map((y) => ({ value: String(y), label: String(y) }));

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = { year: Number(when.year), month: Number(when.month), bands: bands.map((b, i) => ({ up_to: i === bands.length - 1 ? null : Number(b.up_to), rate: Number(b.rate) })) };
    try {
      await api(table ? `/settings/tax-tables/${table.id}` : "/settings/tax-tables", { method: table ? "PUT" : "POST", body });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const CELL = "w-full min-w-0 rounded-lg border border-on-surface/15 bg-surface-container-lowest px-3 py-2 text-body-md outline-none focus:border-primary focus:ring-2 focus:ring-primary/25";
  return (
    <Modal title={table ? "Edit tax table" : "New tax table"} subtitle="Take the bands from the FBR or your accountant." icon="receipt_long" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <div className="grid gap-space-md sm:grid-cols-2">
            <SelectField id="tax-month" label="First payroll month" value={when.month} onChange={(e) => setWhen({ ...when, month: e.target.value })} options={MONTHS} />
            <SelectField id="tax-year" label="Year" value={when.year} onChange={(e) => setWhen({ ...when, year: e.target.value })} options={years} />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-title-sm text-on-surface">Bands of yearly income</legend>
            <div className="grid grid-cols-[1fr_6rem_2.25rem] gap-2 text-label-sm uppercase tracking-wider text-on-surface-variant"><span>Up to (PKR)</span><span>Rate %</span></div>
            {bands.map((b, i) => {
              const last = i === bands.length - 1;
              return (
                <div key={b.key} className="grid grid-cols-[1fr_6rem_2.25rem] items-center gap-2">
                  {last ? <span className="px-3 text-body-md text-on-surface-variant">Everything above</span>
                    : <input type="number" aria-label={`Band ${i + 1}, up to`} min={1} max={1000000000} step="any" value={b.up_to} onChange={(e) => change(b.key, { up_to: e.target.value })} required className={CELL} />}
                  <input type="number" aria-label={`Band ${i + 1}, rate in percent`} min={0} max={100} step="0.01" value={b.rate} onChange={(e) => change(b.key, { rate: e.target.value })} required className={CELL} />
                  {!last && <IconButton icon="delete" danger label={`Remove band ${i + 1}`} onClick={() => setBands(bands.filter((x) => x.key !== b.key))} />}
                </div>
              );
            })}
            {bands.length < 15 && <Button type="button" variant="ghost" icon="add" onClick={add}>Add a band</Button>}
          </fieldset>
          <p className="text-body-sm text-on-surface-variant">Each rate counts only for the part of the income inside its band. The fixed amounts are worked out for you.</p>
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Save table" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function DeleteTable({ table, title, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(`/settings/tax-tables/${table.id}`, { method: "DELETE" });
      onDeleted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title={`Delete the table “${title}”?`} label="Delete table" busyLabel="Deleting…" busy={busy} error={error} onConfirm={remove} onClose={onClose}>
      Those months use the table before it again. Finalized payslips keep their tax.
    </ConfirmDialog>
  );
}
