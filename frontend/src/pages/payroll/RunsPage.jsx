import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Empty, LoadError, PageHeader } from "../../components/cards.jsx";
import { Modal, ModalActions, Pager, SelectField, TD, TH } from "../../components/forms.jsx";
import { Alert, Button } from "../../components/ui.jsx";
import { formatMonth, timeAgo } from "../../lib/format.js";
import { Adjustments, Loans, MONTHS, PayrollTabs } from "./ExtrasTabs.jsx";
import { RunStatus, money } from "./shared.jsx";

const LIMIT = 12;

const VIEWS = {
  runs: ["Payroll", null],
  extras: ["Bonuses and deductions", "One-time amounts for one payroll month. They appear on the payslip."],
  loans: ["Loans", "Money the company lent to employees."],
};

export default function RunsPage() {
  const isHr = useAuth().user.role === "hr";
  const [params, setParams] = useSearchParams();
  const tab = VIEWS[params.get("tab")] ? params.get("tab") : "runs";
  const tabs = <PayrollTabs tab={tab} onChange={(key) => setParams(key === "runs" ? {} : { tab: key }, { replace: true })} />;
  if (tab === "runs") return <Runs isHr={isHr} tabs={tabs} />;
  return (
    <div className="space-y-space-lg">
      <PageHeader title={VIEWS[tab][0]} subtitle={VIEWS[tab][1]} />
      {tabs}
      {tab === "extras" ? <Adjustments isHr={isHr} /> : <Loans isHr={isHr} />}
    </div>
  );
}

// Every monthly run. HR creates drafts, the Admin finalizes them.
function Runs({ isHr, tabs }) {
  const navigate = useNavigate();
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState(useLocation().state?.notice ?? "");
  const { data, error, loading, reload } = useApi(`/payroll/runs?limit=${LIMIT}&offset=${offset}`);
  const drafts = useApi("/payroll/runs?status=draft&limit=1");

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Payroll" subtitle={isHr ? "Create a draft for a month, check it, then ask the Admin to finalize it." : "HR prepares drafts. Finalizing locks a month and releases its payslips."}>
        {isHr && <Button icon="add" onClick={() => setCreating(true)}>New draft</Button>}
      </PageHeader>
      {tabs}
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      {!isHr && drafts.data?.total > 0 && <Alert tone="warning" title={`${drafts.data.total === 1 ? "A draft is" : `${drafts.data.total} drafts are`} waiting`}>Open it, check the numbers, then finalize.</Alert>}

      {error ? <LoadError error={error} onRetry={reload} /> : (
        <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
          {!data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
            : data.items.length === 0 ? (
              <Empty icon="payments" title="No payroll yet">{isHr ? "Create the first draft. It reads attendance and leave for that month." : "HR creates the first draft."}</Empty>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="tabular w-full text-body-md">
                    <thead className="bg-surface-container-low">
                      <tr>
                        <th className={TH}>Month</th>
                        <th className={TH}>Status</th>
                        <th className={`${TH} hidden text-right sm:table-cell`}>Employees</th>
                        <th className={`${TH} hidden text-right lg:table-cell`}>Gross</th>
                        <th className={`${TH} text-right`}>Net pay</th>
                        <th className={`${TH} hidden md:table-cell`}>Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((r) => (
                        <tr key={r.id} className="border-t border-surface-container hover:bg-surface-container-low/60">
                          <td className={TD}><Link to={`/payroll/${r.id}`} className="text-title-sm text-primary hover:underline">{formatMonth(r.period)}</Link></td>
                          <td className={TD}><RunStatus status={r.status} /></td>
                          <td className={`${TD} hidden text-right sm:table-cell`}>{r.totals.employees}</td>
                          <td className={`${TD} hidden text-right lg:table-cell`}>{money(r.totals.prorated_gross)}</td>
                          <td className={`${TD} whitespace-nowrap text-right text-title-sm text-on-surface`}>{money(r.totals.net_pay)}</td>
                          <td className={`${TD} hidden text-body-sm text-on-surface-variant md:table-cell`}>
                            {r.status === "finalized" ? `Finalized ${timeAgo(r.finalized_at)} by ${r.finalized_by}` : `Calculated ${timeAgo(r.calculated_at)}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager offset={offset} limit={LIMIT} total={data.total} noun="month" onChange={setOffset} />
              </>
            )}
        </section>
      )}

      {creating && <NewDraft onClose={() => setCreating(false)} onCreated={(run) => navigate(`/payroll/${run.id}`, { state: { notice: `The draft for ${formatMonth(run.period)} was created.` } })} />}
    </div>
  );
}

function NewDraft({ onClose, onCreated }) {
  // Payroll usually runs after a month ends, so last month is the starting choice
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [form, setForm] = useState({ year: String(last.getFullYear()), month: String(last.getMonth() + 1) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const years = Array.from({ length: 6 }, (_, i) => String(now.getFullYear() - i)).map((y) => ({ value: y, label: y }));
  const future = Number(form.year) === now.getFullYear() && Number(form.month) > now.getMonth() + 1;
  const current = Number(form.year) === now.getFullYear() && Number(form.month) === now.getMonth() + 1;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onCreated(await api("/payroll/runs", { method: "POST", body: { year: Number(form.year), month: Number(form.month) } }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="New payroll draft" subtitle="Pay is worked out from attendance, leave and salaries." icon="payments" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <div className="grid gap-space-md sm:grid-cols-2">
            <SelectField id="month" label="Month" value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} options={MONTHS} />
            <SelectField id="year" label="Year" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} options={years} />
          </div>
          {future && <Alert tone="warning">Payroll cannot be run for a future month.</Alert>}
          {current && <Alert tone="info">This month is not over. Days after today count as worked until you recalculate later.</Alert>}
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy || future} label="Create draft" busyLabel={future ? "Create draft" : "Calculating…"} onCancel={onClose} />
      </form>
    </Modal>
  );
}
