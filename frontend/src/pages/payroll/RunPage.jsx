import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { DashboardSkeleton, KpiCard, LoadError, PageHeader } from "../../components/cards.jsx";
import { ConfirmDialog, Modal } from "../../components/forms.jsx";
import FileButton from "../../components/DownloadButton.jsx";
import { Alert, Button } from "../../components/ui.jsx";
import { formatDay, formatMonth, timeAgo } from "../../lib/format.js";
import { BackLink } from "../employees/shared.jsx";
import { DownloadButton, DraftNotice, PayslipBreakdown, PayslipTable, payslipTitle, RunStatus, money } from "./shared.jsx";

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const short = (v) => `PKR ${whole.format(v)}`;

export default function RunPage() {
  const { id } = useParams();
  const role = useAuth().user.role;
  const navigate = useNavigate();
  const [notice, setNotice] = useState(useLocation().state?.notice ?? "");
  const [dialog, setDialog] = useState(null); // "finalize" | "discard" | a payslip
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { data: run, error: loadError, reload } = useApi(`/payroll/runs/${id}`);

  if (loadError) return <div className="space-y-space-lg"><BackLink to="/payroll">Payroll</BackLink><LoadError error={loadError} onRetry={reload} /></div>;
  if (!run) return <DashboardSkeleton />;
  const draft = run.status === "draft";
  const month = formatMonth(run.period);
  const t = run.totals;

  async function act(action, message) {
    setBusy(action);
    setError("");
    setNotice("");
    try {
      if (action === "discard") {
        await api(`/payroll/runs/${id}`, { method: "DELETE" });
        navigate("/payroll", { replace: true, state: { notice: `The ${month} draft was discarded.` } });
        return;
      }
      await api(`/payroll/runs/${id}/${action}`, { method: "POST" });
      setNotice(message);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
      setDialog(null);
    }
  }

  return (
    <div className="space-y-space-lg">
      <BackLink to="/payroll">Payroll</BackLink>
      <PageHeader title={<span className="flex flex-wrap items-center gap-space-sm">{month} <RunStatus status={run.status} /></span>}
        subtitle={draft ? `Calculated ${timeAgo(run.calculated_at)} by ${run.created_by ?? "HR"}. ${run.working_days} working days.` : `Finalized ${timeAgo(run.finalized_at)} by ${run.finalized_by}. ${run.working_days} working days.`}>
        <FileButton path={`/payroll/runs/${id}/export`} filename="payroll.csv" label="Export CSV" />
        {draft && role === "hr" && (
          <>
            <Button variant="secondary" icon="refresh" disabled={Boolean(busy)} onClick={() => act("recalculate", "The draft was recalculated with the latest attendance, leave and salaries.")}>
              {busy === "recalculate" ? "Recalculating…" : "Recalculate"}
            </Button>
            <Button variant="secondary" icon="delete" disabled={Boolean(busy)} onClick={() => setDialog("discard")}>Discard draft</Button>
          </>
        )}
        {draft && role === "admin" && <Button icon="lock" disabled={Boolean(busy) || run.needs_recalculation} onClick={() => setDialog("finalize")}>Finalize and lock</Button>}
      </PageHeader>

      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      {error && !dialog && <Alert onClose={() => setError("")}>{error}</Alert>}
      {run.needs_recalculation && (
        <Alert tone="warning" title="This draft is out of date">
          Pay rules, bonuses, deductions or loans changed after it was calculated. {role === "hr" ? "Recalculate it, so the Admin can finalize it." : "Ask HR to recalculate it. Then you can finalize it."}
        </Alert>
      )}
      {draft && run.month_in_progress && (
        <Alert tone="warning" title="Calculated before the month ended">
          It was worked out on {formatDay(run.as_of_date, { day: "numeric", month: "long" })}, so later days count as worked. {role === "hr" ? "Recalculate after the month ends." : "Ask HR to recalculate after the month ends."}
        </Alert>
      )}
      {draft ? <DraftNotice /> : <Alert tone="success">Locked. Employees can download their payslips.</Alert>}

      <div className="grid gap-space-md sm:grid-cols-2 xl:grid-cols-4 xl:gap-space-lg">
        <KpiCard label="Employees paid" icon="groups" value={t.employees} note={`Monthly gross ${short(t.gross_salary)}`} />
        <KpiCard label="Pay for days employed" icon="payments" tone="blue" unit="PKR" value={whole.format(t.prorated_gross + t.bonus)} note={t.bonus > 0 ? `Including ${short(t.bonus)} bonuses` : "Before deductions"} />
        <KpiCard label="Deductions and tax" icon="trending_down" tone="red" unit="PKR" value={whole.format(t.prorated_gross + t.bonus - t.net_pay)}
          note={`${short(t.attendance_deduction)} attendance, ${short(t.tax)} tax${t.other_deductions + t.loan_repayment > 0 ? `, ${short(t.other_deductions + t.loan_repayment)} other and loans` : ""}`} />
        <KpiCard label="Net pay" icon="wallet" tone="teal" unit="PKR" value={whole.format(t.net_pay)} note="Paid to employees" />
      </div>

      <PayslipTable run={run} onOpen={(slip) => setDialog(slip)} />

      {dialog === "finalize" && (
        <ConfirmDialog title={`Finalize ${month}?`} label="Finalize and lock" busyLabel="Finalizing…" busy={busy === "finalize"} error={error}
          onConfirm={() => act("finalize", `${month} is finalized. Employees were told their payslips are ready.`)} onClose={() => { setDialog(null); setError(""); }}>
          <p>{t.employees} payslips with a total net pay of {money(t.net_pay)} are locked and sent to employees. This cannot be undone.</p>
          {run.month_in_progress && <p className="mt-2 text-tertiary">This draft was calculated before the month ended.</p>}
        </ConfirmDialog>
      )}
      {dialog === "discard" && (
        <ConfirmDialog title={`Discard the ${month} draft?`} label="Discard draft" busyLabel="Discarding…" busy={busy === "discard"} error={error}
          onConfirm={() => act("discard")} onClose={() => { setDialog(null); setError(""); }}>
          The draft and its payslips are deleted. You can create a new draft for this month at any time.
        </ConfirmDialog>
      )}
      {dialog?.id && (
        <Modal title={payslipTitle(dialog)} subtitle={`${dialog.employee.employee_code} · ${dialog.designation}, ${dialog.department}`} icon="receipt_long" onClose={() => setDialog(null)}>
          <div className="p-space-lg"><PayslipBreakdown slip={dialog} /></div>
          <div className="flex justify-end gap-space-sm bg-surface-container-low px-space-lg py-space-md">
            <Button type="button" variant="secondary" data-cancel onClick={() => setDialog(null)}>Close</Button>
            <DownloadButton slip={dialog} variant="primary" label={draft ? "Draft PDF" : "Download PDF"} />
          </div>
        </Modal>
      )}
    </div>
  );
}
