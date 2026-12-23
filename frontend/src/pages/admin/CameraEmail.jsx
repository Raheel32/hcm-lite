import { useState } from "react";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Card, Pill } from "../../components/cards.jsx";
import { CheckField } from "../../components/forms.jsx";
import { Alert, Button } from "../../components/ui.jsx";
import { plural } from "../../lib/format.js";

// Saves right when the box is changed
export function CameraCard() {
  const { data, error, reload } = useApi("/settings/camera");
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  async function change(e) {
    const ask_for_photo = e.target.checked;
    setBusy(true);
    setSaveError("");
    try {
      await api("/settings/camera", { method: "PUT", body: { ask_for_photo } });
      reload();
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Photo at check-in" subtitle="A selfie that HR and the Admin can look at. Saved as soon as you change it.">
      {(error || saveError) && <div className="mb-space-md"><Alert>{saveError || error.message}</Alert></div>}
      {data && (
        <CheckField label="Ask for a photo at check-in" checked={data.ask_for_photo} disabled={busy} onChange={change}
          hint="Tell your employees before you switch this on. Photos are deleted after 30 days, and no software recognises faces. Someone without a working camera can still check in, and HR sees that the photo is missing." />
      )}
    </Card>
  );
}

export function EmailCard() {
  const { data, error, reload } = useApi("/settings/email");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  async function test() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await api("/settings/email/test", { method: "POST" }));
    } catch (err) {
      setResult({ ok: false, message: err.message });
    } finally {
      setBusy(false);
      reload();
    }
  }
  return (
    <Card title="Emails" subtitle="Tell people about leave decisions, corrections, payslips and new documents."
      action={data && <Pill tone={data.enabled ? "teal" : "blue"}>{data.enabled ? "On" : "Off"}</Pill>}>
      {error && <Alert>{error.message}</Alert>}
      {data && (data.enabled ? (
        <div className="space-y-space-md">
          <p className="text-body-md text-on-surface-variant [overflow-wrap:anywhere]">
            Sent from {data.sender}{data.web_address && `, with a link to ${data.web_address}`}. In the last 30 days: {plural(data.sent, "email")} sent, {data.waiting} waiting, {data.failed} failed.
            Emails hold no amounts, reasons or passwords.
          </p>
          {data.last_problem && <Alert tone="warning" title="Last problem">{data.last_problem}</Alert>}
          {result && <Alert tone={result.ok ? "success" : "error"} onClose={() => setResult(null)}>{result.message}</Alert>}
          <div className="flex"><Button type="button" variant="secondary" icon="mail" disabled={busy} onClick={test}>{busy ? "Sending…" : "Send me a test email"}</Button></div>
        </div>
      ) : (
        <p className="text-body-md text-on-surface-variant">
          No emails are sent. To switch them on, set EMAIL_API_KEY and EMAIL_FROM on the server. The steps are in the README, under “Emails”. Everything also works without them.
        </p>
      ))}
    </Card>
  );
}
