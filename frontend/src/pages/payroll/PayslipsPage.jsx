import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Card, DashboardSkeleton, Empty, LoadError, PageHeader, Select } from "../../components/cards.jsx";
import { Modal, Pager } from "../../components/forms.jsx";
import { Button } from "../../components/ui.jsx";
import { formatMonth } from "../../lib/format.js";
import { LoanProgress } from "./ExtrasTabs.jsx";
import { DownloadButton, PayslipBreakdown, PayslipTable, payslipTitle, money } from "./shared.jsx";

export default function PayslipsPage() {
  return useAuth().user.role === "employee" ? <MyPayslips /> : <StaffPayslips />;
}

// HR and Admin: the payslips of a finalized month
function StaffPayslips() {
  const { data, error, reload } = useApi("/payroll/runs?status=finalized&limit=100");
  const [chosen, setChosen] = useState("");
  const [slip, setSlip] = useState(null);
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <DashboardSkeleton />;
  const run = data.items.find((r) => String(r.id) === chosen) ?? data.items[0];

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Payslips" subtitle="Payslips of finalized months. Drafts are on the Payroll page.">
        {run && <Select label="Month" icon="calendar_month" value={String(run.id)} onChange={setChosen} options={data.items.map((r) => ({ value: String(r.id), label: formatMonth(r.period) }))} />}
      </PageHeader>
      {!run ? (
        <Card><Empty icon="receipt_long" title="No finalized payroll yet">Payslips appear here once the Admin finalizes a month. <Link to="/payroll" className="text-primary underline">Open payroll</Link></Empty></Card>
      ) : <PayslipTable key={run.id} run={run} onOpen={setSlip} />}
      {slip && (
        <Modal title={payslipTitle(slip)} subtitle={`${slip.employee.employee_code} · ${slip.designation}, ${slip.department}`} icon="receipt_long" onClose={() => setSlip(null)}>
          <div className="p-space-lg"><PayslipBreakdown slip={slip} /></div>
          <div className="flex justify-end gap-space-sm bg-surface-container-low px-space-lg py-space-md">
            <Button type="button" variant="secondary" data-cancel onClick={() => setSlip(null)}>Close</Button>
            <DownloadButton slip={slip} variant="primary" />
          </div>
        </Modal>
      )}
    </div>
  );
}

const LIMIT = 12;

// An employee's own payslips: a list of months and the chosen statement
function MyPayslips() {
  const [offset, setOffset] = useState(0);
  const [chosen, setChosen] = useState(null);
  const { data, error, reload } = useApi(`/payroll/payslips/me?limit=${LIMIT}&offset=${offset}`);
  const loans = useApi("/payroll/loans/me");
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <DashboardSkeleton />;
  const slip = data.items.find((s) => s.id === chosen) ?? data.items[0];

  return (
    <div className="space-y-space-lg">
      <PageHeader title="My payslips" subtitle="Your pay for each finalized month." />
      {data.total === 0 ? (
        <Card><Empty icon="receipt_long" title="No payslips yet">Each month's payslip appears here after the Admin finalizes payroll.</Empty></Card>
      ) : (
        <div className="grid items-start gap-space-lg lg:grid-cols-3">
          <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card">
            <ul>
              {data.items.map((s) => (
                <li key={s.id} className="border-b border-surface-container last:border-0">
                  <button type="button" aria-pressed={s.id === slip?.id} onClick={() => setChosen(s.id)}
                    className={`flex w-full items-center justify-between gap-space-sm px-space-md py-3 text-start transition-colors ${s.id === slip?.id ? "bg-primary/10" : "hover:bg-surface-container-low"}`}>
                    <span className="text-title-sm text-on-surface">{formatMonth(s.period)}</span>
                    <span className="tabular text-body-md text-on-surface-variant">{money(s.net_pay)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <Pager offset={offset} limit={LIMIT} total={data.total} noun="payslip" onChange={(o) => { setOffset(o); setChosen(null); }} />
          </section>
          {slip && (
            <Card title={formatMonth(slip.period)} subtitle={`${slip.employee.employee_code} · ${slip.designation}, ${slip.department}`} className="lg:col-span-2"
              action={<DownloadButton slip={slip} variant="primary" />}>
              <PayslipBreakdown slip={slip} />
            </Card>
          )}
        </div>
      )}
      {loans.data?.items.length > 0 && (
        <Card title="My loans" subtitle="One installment is taken from each month's pay.">
          <ul className="space-y-space-lg">{loans.data.items.map((l) => <li key={l.id}><LoanProgress loan={l} /></li>)}</ul>
        </Card>
      )}
    </div>
  );
}
