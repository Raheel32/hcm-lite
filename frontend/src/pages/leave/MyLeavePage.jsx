import { useEffect, useState } from "react";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Card, DashboardSkeleton, Empty, LoadError, PageHeader, Pill } from "../../components/cards.jsx";
import { ConfirmDialog, SelectField, TextArea } from "../../components/forms.jsx";
import { LeaveBalances } from "../../components/LeaveBalances.jsx";
import { RequestList, RequestRow, StatusTabs } from "../../components/requests.jsx";
import { Alert, Button, Field, Icon } from "../../components/ui.jsx";
import { formatRange, plural, toDay } from "../../lib/format.js";
import { t } from "../../i18n/index.js";

const BLANK = { leave_type_id: "", start_date: "", end_date: "", reason: "" };

export default function MyLeavePage() {
  const balance = useApi("/leave/balance");
  const [form, setForm] = useState(BLANK);
  const [status, setStatus] = useState("");
  const [cancelling, setCancelling] = useState(null);
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);

  function done(message) {
    setCancelling(null);
    setNotice(message);
    setVersion((v) => v + 1);
    window.scrollTo(0, 0); // the notice is at the top
    balance.reload();
  }

  if (balance.error) return <LoadError error={balance.error} onRetry={balance.reload} />;
  if (!balance.data) return <DashboardSkeleton />;

  return (
    <div className="space-y-space-lg">
      <PageHeader title="My leave" subtitle="Your balance, new requests and history." />
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      <LeaveBalances balance={balance.data} />
      {balance.data.items.length > 0 && (
        <div className="grid items-start gap-space-lg lg:grid-cols-5">
          <ApplyForm form={form} setForm={setForm} types={balance.data.items} version={version}
            onSent={(leave) => { setForm(BLANK); done(t("Your request for {days} was sent to HR.", { days: plural(leave.days, "working day") })); }} />
          <SmartLeave onFill={setForm} />
        </div>
      )}

      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-space-sm p-space-md">
          <h2 className="text-title-md text-on-surface">{t("My requests")}</h2>
          <StatusTabs value={status} onChange={setStatus} />
        </div>
        <RequestList key={version} path="/leave/me" query={status && `&status=${status}`} noun="request"
          empty={<Empty icon="event_available" title={status ? "No requests here" : "No leave requests yet"} />}
          renderItem={(l) => (
            <RequestRow key={l.id} title={l.leave_type.name} detail={`${formatRange(l.start_date, l.end_date)} (${plural(l.days, "working day")})`}
              reason={l.reason} status={l.status} comment={l.review_comment}>
              {/* Approved leave can be cancelled until the day before it starts */}
              {(l.status === "pending" || (l.status === "approved" && l.start_date > toDay(new Date()))) && (
                <Button variant="secondary" onClick={() => { setNotice(""); setCancelling(l); }}>Cancel</Button>
              )}
            </RequestRow>
          )} />
      </section>

      {cancelling && <CancelLeave leave={cancelling} onClose={() => setCancelling(null)} onDone={() => done("The leave request was cancelled.")} />}
    </div>
  );
}

function ApplyForm({ form, setForm, types, version, onSent }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { leave_type_id: type, start_date: start, end_date: end } = form;

  // The server counts the working days and checks the balance while the form is filled in
  const [previewPath, setPreviewPath] = useState(null);
  useEffect(() => {
    const ready = type && start && end;
    const timer = setTimeout(() => setPreviewPath(ready ? `/leave/preview?leave_type_id=${type}&start_date=${start}&end_date=${end}&v=${version}` : null), 300);
    return () => clearTimeout(timer);
  }, [type, start, end, version]);
  const preview = useApi(previewPath);

  const set = (key) => (e) => {
    const next = { ...form, [key]: e.target.value };
    if (key === "start_date" && next.start_date && next.end_date < next.start_date) next.end_date = next.start_date;
    setForm(next);
    setError("");
  };
  const from = new Date();
  from.setDate(from.getDate() - 30);
  const until = new Date();
  until.setDate(until.getDate() + 365);

  async function send(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const leave = await api("/leave", { method: "POST", body: { ...form, leave_type_id: Number(type) } });
      onSent(leave);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Request leave" subtitle="Weekends and holidays are not counted." className="lg:col-span-3">
      <form onSubmit={send} className="space-y-space-md">
        <SelectField id="leave_type_id" label="Leave type" value={type} onChange={set("leave_type_id")} required placeholder="Choose a leave type"
          options={types.map((type) => ({ value: String(type.leave_type_id), label: `${type.leave_type} (${type.is_unlimited ? t("no yearly limit") : t("{n} left", { n: type.remaining })}${type.is_paid ? "" : t(", unpaid")})` }))} />
        <div className="grid gap-space-md sm:grid-cols-2">
          <Field id="start_date" label="First day" type="date" value={start} onChange={set("start_date")} required min={toDay(from)} max={toDay(until)} />
          <Field id="end_date" label="Last day" type="date" value={end} onChange={set("end_date")} required min={start || toDay(from)} max={toDay(until)} />
        </div>
        <div aria-live="polite">
          {previewPath && (preview.error ? <Alert tone="warning">{preview.error.message}</Alert> : preview.data && (
            <Alert tone="info">
              <span className={preview.loading ? "opacity-60" : ""}>
                <strong>{plural(preview.data.working_days, "working day")}.</strong>{" "}
                {preview.data.available_after !== null && t("You will have {days} left.", { days: plural(preview.data.available_after, "day") })}
              </span>
            </Alert>
          ))}
        </div>
        <TextArea id="reason" label="Reason" value={form.reason} onChange={set("reason")} required minLength={3} maxLength={500} rows={3} />
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end"><Button disabled={busy}>{busy ? "Sending…" : "Send to HR"}</Button></div>
      </form>
    </Card>
  );
}

// Fills in the form from a sentence. Nothing is sent until the employee presses "Send to HR".
function SmartLeave({ onFill }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState("");

  async function run(e) {
    e.preventDefault();
    setBusy(true);
    setAnswer(null);
    setError("");
    try {
      const res = await api("/ai/smart-leave", { method: "POST", body: { text } });
      setAnswer(res);
      const s = res.suggestion;
      if (s) onFill({ leave_type_id: String(s.leave_type_id), start_date: s.start_date, end_date: s.end_date, reason: s.reason });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-ai/25 bg-ai-tint p-space-lg shadow-card lg:col-span-2">
      <div className="flex items-center gap-space-md">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ai text-white"><Icon name="auto_awesome" filled className="text-[22px]" /></span>
        <div>
          <h2 className="text-title-md text-on-surface">{t("Fill in with AI")}</h2>
          <p className="text-body-sm text-on-surface-variant">{t("Describe your leave in your own words.")}</p>
        </div>
      </div>
      <form onSubmit={run} className="mt-space-md space-y-space-md">
        <TextArea id="smart" label="Your leave" value={text} onChange={(e) => setText(e.target.value)} required minLength={3} maxLength={500} rows={3}
          placeholder={t("Sick leave tomorrow, I have a doctor's appointment")} />
        <Button variant="ai" disabled={busy}>{busy ? "Reading…" : "Fill in the form"}</Button>
      </form>
      <div aria-live="polite" className="mt-space-md space-y-space-sm empty:hidden">
        {answer?.suggestion && (
          <>
            <Pill tone="purple">{answer.label}</Pill>
            <p className="text-body-md text-on-surface">{t("The form is filled in. Check it before you send it.")}</p>
          </>
        )}
        {answer?.warning && <Alert tone="warning">{answer.warning}</Alert>}
        {answer?.message && <Alert tone="info">{answer.message}</Alert>}
        {error && <Alert>{error}</Alert>}
      </div>
    </section>
  );
}

function CancelLeave({ leave, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await api(`/leave/${leave.id}/cancel`, { method: "POST" });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title="Cancel this leave?" label="Cancel leave" dismiss="Keep it" busyLabel="Cancelling…" busy={busy} error={error} onConfirm={confirm} onClose={onClose}>
      {t("{leave}, {dates}. {days} will return to your balance.", { leave: leave.leave_type.name, dates: formatRange(leave.start_date, leave.end_date), days: plural(leave.days, "day") })}
    </ConfirmDialog>
  );
}
