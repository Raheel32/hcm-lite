import { useEffect, useState } from "react";
import { useApi } from "../../api/useApi.js";
import { Empty, LoadError, Pill, Select } from "../../components/cards.jsx";
import { IconButton, Pager, SearchBox, TD, TH } from "../../components/forms.jsx";
import { Facts } from "../../components/requests.jsx";
import FileButton from "../../components/DownloadButton.jsx";
import { Alert } from "../../components/ui.jsx";
import { formatMonth } from "../../lib/format.js";
import { ltr, t } from "../../i18n/index.js";

// Payroll amounts keep their paisa, so the parts always add up on screen
const exact = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (v) => ltr(`PKR\u00a0${exact.format(v)}`); // no line break inside an amount
const minus = (v) => (v > 0 ? ltr(`−\u00a0${money(v)}`) : money(0));

export function RunStatus({ status }) {
  return status === "finalized" ? <Pill tone="teal">Finalized</Pill> : <Pill tone="amber">Draft</Pill>;
}

export function DownloadButton({ slip, variant = "secondary", label = "Download PDF" }) {
  return <FileButton path={`/payroll/payslips/${slip.id}/pdf`} filename={`payslip-${slip.employee.employee_code}-${slip.period}.pdf`} label={label} variant={variant} />;
}

const KINDS = { bonus: "Bonus", deduction: "Deduction", loan: "Loan installment" };
const items = (slip, kinds) => slip.items.filter((i) => kinds.includes(i.kind)).map((i, n) => [
  <span key={n}>{t(KINDS[i.kind])}: {i.title}{i.amount < i.full_amount && <span className="block text-body-sm">{t("The pay was too low for all of {amount}", { amount: money(i.full_amount) })}</span>}</span>,
  i.kind === "bonus" ? ltr(`+ ${money(i.amount)}`) : minus(i.amount),
]);

// Everything on one payslip, in the order the pay is worked out
export function PayslipBreakdown({ slip }) {
  return (
    <div className="space-y-space-md">
      <div className="rounded-lg bg-primary/10 p-space-md">
        <p className="text-label-sm uppercase tracking-wider text-on-surface-variant">{t("Net pay")}</p>
        <p className="tabular text-headline-md text-on-surface">{money(slip.net_pay)}</p>
      </div>
      <Section title="Monthly salary" rows={[
        ["Basic", money(slip.basic)],
        ["House rent allowance", money(slip.hra)],
        ["Medical allowance", money(slip.medical)],
        ["Gross", money(slip.gross_salary)],
      ]} />
      <Section title="Days" rows={[
        ["Working days in the month", slip.working_days],
        ["Days employed", slip.payable_days],
        slip.absent_days > 0 && ["Absent", slip.absent_days],
        slip.unpaid_days > 0 && ["Unpaid leave", slip.unpaid_days],
        slip.half_days > 0 && ["Half days (count as ½)", slip.half_days],
        slip.late_penalty_days > 0 && [t("Penalty for {n} late arrivals", { n: slip.late_count }), slip.late_penalty_days],
        ["Days deducted", slip.deduction_days],
      ]} />
      <Section title="Pay" rows={[
        ["Pay for days employed", money(slip.prorated_gross)],
        ["Attendance deduction", minus(slip.attendance_deduction)],
        ...items(slip, ["bonus"]),
        ["Income tax", minus(slip.tax)],
        ...items(slip, ["deduction", "loan"]),
        ["Net pay", money(slip.net_pay)],
      ]} />
      <p className="text-body-sm text-on-surface-variant">
        {t(`A day costs {amount} (gross ÷ working days). Tax is worked out on the full monthly gross${slip.bonus > 0 ? " plus the bonus" : ""}.`, { amount: money(slip.per_day_rate) })}
      </p>
    </div>
  );
}

function Section({ title, rows }) {
  return (
    <div>
      <h3 className="mb-1 text-label-md uppercase tracking-wider text-on-surface-variant">{t(title)}</h3>
      <Facts rows={rows} />
    </div>
  );
}

const LIMIT = 50;

// The payslips of one run, for HR and the Admin
export function PayslipTable({ run, onOpen }) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [offset, setOffset] = useState(0);
  const departments = useApi("/departments?include_inactive=true");

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(text.trim()); setOffset(0); }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const query = new URLSearchParams({ limit: LIMIT, offset });
  if (search) query.set("search", search);
  if (department) query.set("department_id", department);
  const { data, error, loading, reload } = useApi(`/payroll/runs/${run.id}/payslips?${query}&v=${run.calculated_at}`);

  return (
    <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
      <div className="flex flex-wrap items-center gap-space-sm p-space-md">
        <SearchBox label="Search name or code" value={text} onChange={setText} className="w-full sm:w-72" />
        <Select label="Department" icon="domain" value={department} onChange={(v) => { setDepartment(v); setOffset(0); }}
          options={[{ value: "", label: "All departments" }, ...(departments.data ?? []).map((d) => ({ value: String(d.id), label: d.name }))]} />
      </div>
      {error ? <LoadError error={error} onRetry={reload} />
        : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
        : data.items.length === 0 ? <Empty icon="search" title="No matches">Try another name or department.</Empty> : (
          <>
            <div className="overflow-x-auto">
              <table className="tabular w-full text-body-md">
                <thead className="bg-surface-container-low">
                  <tr>
                    <th className={TH}>Employee</th>
                    <th className={`${TH} hidden text-end lg:table-cell`}>Days employed</th>
                    <th className={`${TH} hidden text-end md:table-cell`}>Gross</th>
                    <th className={`${TH} hidden text-end md:table-cell`}>Deductions</th>
                    <th className={`${TH} hidden text-end lg:table-cell`}>Tax</th>
                    <th className={`${TH} text-end`}>Net pay</th>
                    <th className={TH}><span className="sr-only">Details</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((s) => (
                    <tr key={s.id} className="border-t border-surface-container hover:bg-surface-container-low/60">
                      <td className={TD}>
                        <span className="block text-title-sm text-on-surface [overflow-wrap:anywhere]">{s.employee.full_name}</span>
                        <span className="block text-body-sm text-on-surface-variant">{s.employee.employee_code} · {s.department}</span>
                      </td>
                      <td className={`${TD} hidden text-end lg:table-cell`}>
                        {s.payable_days} of {s.working_days}
                        {s.deduction_days > 0 && <span className="block text-body-sm text-error">{s.deduction_days} deducted</span>}
                      </td>
                      <td className={`${TD} hidden text-end md:table-cell`}>{money(s.prorated_gross + s.bonus)}</td>
                      <td className={`${TD} hidden text-end md:table-cell`}>{s.attendance_deduction + s.other_deductions + s.loan_repayment > 0 ? minus(s.attendance_deduction + s.other_deductions + s.loan_repayment) : "–"}</td>
                      <td className={`${TD} hidden text-end lg:table-cell`}>{minus(s.tax)}</td>
                      <td className={`${TD} whitespace-nowrap text-end text-title-sm text-on-surface`}>{money(s.net_pay)}</td>
                      <td className={`${TD} py-1.5 text-end`}><IconButton icon="receipt_long" label={`Payslip of ${s.employee.full_name}`} onClick={() => onOpen(s)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager offset={offset} limit={LIMIT} total={data.total} noun="payslip" onChange={setOffset} />
          </>
        )}
    </section>
  );
}

export function payslipTitle(slip) {
  return `${slip.employee.full_name}, ${formatMonth(slip.period)}`;
}

export function DraftNotice() {
  return <Alert tone="info">This is a draft. Employees see their payslips only after the Admin finalizes it.</Alert>;
}
