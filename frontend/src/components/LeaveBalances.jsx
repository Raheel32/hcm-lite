import { Card, Empty, Pill } from "./cards.jsx";
import { t } from "../i18n/index.js";

export function LeaveBalances({ balance }) {
  return (
    <section>
      <h2 className="text-title-md text-on-surface">{t("Leave balance")}</h2>
      <p className="mb-space-md text-body-sm text-on-surface-variant">{t("Working days for {year}", { year: balance.year })}</p>
      {balance.items.length === 0 ? (
        <Card><Empty icon="event_busy" title="No leave types yet">Your Admin has not set up leave types.</Empty></Card>
      ) : (
        <div className="grid gap-space-lg sm:grid-cols-2 xl:grid-cols-4">
          {balance.items.map((b) => (
            <Card key={b.leave_type_id}>
              <div className="flex items-start justify-between gap-space-sm">
                <h3 className="text-title-sm text-on-surface">{b.leave_type}</h3>
                <Pill tone={b.is_paid ? "teal" : "amber"}>{b.is_paid ? "Paid" : "Unpaid"}</Pill>
              </div>
              <p className="tabular mt-space-md text-metric-kpi text-on-surface">
                {b.is_unlimited ? b.used : b.remaining}{" "}
                <span className="text-title-sm text-on-surface-variant">{t(b.is_unlimited ? "days used" : "days left")}</span>
              </p>
              {!b.is_unlimited && (
                <div className="mt-space-sm h-2 overflow-hidden rounded-full bg-surface-container">
                  <div className="h-full rounded-full bg-primary-container" style={{ width: `${b.yearly_quota ? (b.remaining / b.yearly_quota) * 100 : 0}%` }} />
                </div>
              )}
              <p className="mt-2 text-body-sm text-on-surface-variant">
                {b.is_unlimited ? t("No yearly limit") : t("{used} of {quota} used", { used: b.used, quota: b.yearly_quota })}{b.pending > 0 && t(", {n} pending", { n: b.pending })}
              </p>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
