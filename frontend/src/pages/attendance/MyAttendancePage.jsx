import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client.js";
import { Card, Empty, PageHeader } from "../../components/cards.jsx";
import { ConfirmDialog, Modal, ModalActions, TextArea } from "../../components/forms.jsx";
import { Facts, RequestList, RequestRow } from "../../components/requests.jsx";
import { Alert, Button, Field } from "../../components/ui.jsx";
import { formatDay, formatOfficeTime, toDay } from "../../lib/format.js";
import { MonthView, dayFacts, thisMonth } from "./month.jsx";
import { isUrdu, t } from "../../i18n/index.js";

const LONG = { weekday: "long", day: "numeric", month: "long", year: "numeric" };

export default function MyAttendancePage() {
  const navigate = useNavigate();
  const [month, setMonth] = useState(thisMonth);
  const [dialog, setDialog] = useState(null); // { type: "day" | "correct", entry } or { type: "cancel", request }
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);

  function done(message) {
    setDialog(null);
    setNotice(message);
    setVersion((v) => v + 1);
    window.scrollTo(0, 0); // the notice is at the top
  }

  return (
    <div className="space-y-space-lg">
      <PageHeader title="My attendance" subtitle="Choose a day to see it or to ask HR for a correction.">
        <Button icon="schedule" onClick={() => navigate("/")}>Check in or out</Button>
      </PageHeader>
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      <MonthView path="/attendance/me" month={month} onMonth={setMonth} onDay={(entry) => { setNotice(""); setDialog({ type: "day", entry }); }} />

      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card">
        <div className="p-space-md">
          <h2 className="text-title-md text-on-surface">{t("My correction requests")}</h2>
          <p className="text-body-sm text-on-surface-variant">{t("HR approves or rejects them.")}</p>
        </div>
        <RequestList key={version} path="/attendance/corrections/me" noun="request"
          empty={<Empty icon="history" title="No correction requests">Choose a day above if a time is wrong or missing.</Empty>}
          renderItem={(c) => (
            <RequestRow key={c.id} title={formatDay(c.date, LONG)} detail={requestedTimes(c)} reason={c.reason} status={c.status} comment={c.review_comment}>
              {c.status === "pending" && <Button variant="secondary" onClick={() => { setNotice(""); setDialog({ type: "cancel", request: c }); }}>Cancel</Button>}
            </RequestRow>
          )} />
      </section>

      {dialog?.type === "day" && <DayDialog entry={dialog.entry} onClose={() => setDialog(null)} onCorrect={() => setDialog({ type: "correct", entry: dialog.entry })} />}
      {dialog?.type === "correct" && <CorrectionForm entry={dialog.entry} onClose={() => setDialog(null)} onSaved={() => done("Your correction request was sent to HR.")} />}
      {dialog?.type === "cancel" && <CancelCorrection request={dialog.request} onClose={() => setDialog(null)} onDone={() => done("The correction request was cancelled.")} />}
    </div>
  );
}

export const requestedTimes = (c) => [
  c.requested_check_in && t("Check in {time}", { time: formatOfficeTime(c.requested_check_in) }),
  c.requested_check_out && t("Check out {time}", { time: formatOfficeTime(c.requested_check_out) }),
].filter(Boolean).join(isUrdu() ? "، " : ", ");

function DayDialog({ entry, onClose, onCorrect }) {
  // The server accepts corrections for the last 30 days
  const limit = new Date();
  limit.setDate(limit.getDate() - 30);
  const open = entry.date >= toDay(limit);
  return (
    <Modal title={formatDay(entry.date, LONG)} icon="calendar_month" onClose={onClose}>
      <div className="space-y-space-md p-space-lg">
        <Facts rows={dayFacts(entry)} />
        {!open && <p className="text-body-md text-on-surface-variant">{t("Corrections can only be requested for the last 30 days.")}</p>}
      </div>
      <div className="flex justify-end gap-space-sm bg-surface-container-low px-space-lg py-space-md">
        <Button type="button" variant="secondary" data-cancel onClick={onClose}>Close</Button>
        {open && <Button type="button" icon="edit" onClick={onCorrect}>Request correction</Button>}
      </div>
    </Modal>
  );
}

function CorrectionForm({ entry, onClose, onSaved }) {
  const blank = !entry.check_in; // no record for this day: HR needs both times
  const [form, setForm] = useState({ check_in: "", check_out: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bind = (key) => ({ id: key, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });

  async function save(e) {
    e.preventDefault();
    if (!form.check_in && !form.check_out) { setError("Fill in the time that should change."); return; }
    setBusy(true);
    setError("");
    try {
      await api("/attendance/corrections", {
        method: "POST",
        body: { date: entry.date, check_in: form.check_in || null, check_out: form.check_out || null, reason: form.reason },
      });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Request a correction" subtitle={formatDay(entry.date, LONG)} icon="edit" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <p className="text-body-md text-on-surface-variant">
            {t(blank ? "This day has no record, so give both times. Use office time." : "Fill in only the time that is wrong or missing. Use office time.")}
          </p>
          <div className="grid gap-space-md sm:grid-cols-2">
            <Field label="Correct check in" type="time" {...bind("check_in")} required={blank} hint={blank ? undefined : t("Now: {time}", { time: formatOfficeTime(entry.check_in) })} />
            <Field label="Correct check out" type="time" {...bind("check_out")} required={blank} hint={blank ? undefined : t("Now: {time}", { time: formatOfficeTime(entry.check_out) })} />
          </div>
          <TextArea label="Reason" {...bind("reason")} required minLength={5} maxLength={500} rows={3} />
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Send to HR" busyLabel="Sending…" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function CancelCorrection({ request, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await api(`/attendance/corrections/${request.id}/cancel`, { method: "POST" });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title="Cancel this request?" label="Cancel request" dismiss="Keep it" busyLabel="Cancelling…" busy={busy} error={error} onConfirm={confirm} onClose={onClose}>
      {t("Your attendance for {date} stays as it is. You can send a new request later.", { date: formatDay(request.date, LONG) })}
    </ConfirmDialog>
  );
}
