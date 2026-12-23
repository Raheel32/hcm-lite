import { useState } from "react";
import { api } from "../../api/client.js";
import { useApi } from "../../api/useApi.js";
import { Card, DashboardSkeleton, LoadError, PageHeader } from "../../components/cards.jsx";
import { CheckField } from "../../components/forms.jsx";
import { Alert, Button, Field } from "../../components/ui.jsx";
import { timeAgo } from "../../lib/format.js";
import { CameraCard, EmailCard } from "./CameraEmail.jsx";
import { LatePenaltyCard, TaxCard } from "./PayRules.jsx";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// The rules attendance, leave and payroll are worked out with. Only the Admin changes them.
export default function SettingsPage() {
  const { data, error, reload } = useApi("/settings");
  const [notice, setNotice] = useState(""); // kept here: the form starts afresh from the saved values
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <DashboardSkeleton />;
  return (
    <div className="space-y-space-lg">
      <SettingsForm key={data.updated_at ?? "new"} saved={data} notice={notice} setNotice={setNotice} onSaved={() => { setNotice("Settings saved."); reload(); }} />
      <CameraCard />
      <LatePenaltyCard />
      <TaxCard />
      <EmailCard />
      <AiPrivacy />
    </div>
  );
}

// Saves on its own, right when the box is changed
function AiPrivacy() {
  const { data, error, reload } = useApi("/settings/ai");
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");

  async function change(e) {
    const share_employee_names = e.target.checked;
    setBusy(true);
    setSaveError("");
    try {
      await api("/settings/ai", { method: "PUT", body: { share_employee_names } });
      reload();
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="AI assistant" subtitle="What may be sent to the outside AI service. Saved as soon as you change it.">
      {(error || saveError) && <div className="mb-space-md"><Alert>{saveError || error.message}</Alert></div>}
      {data && (
        <CheckField label="Share employee names" checked={data.share_employee_names} disabled={busy} onChange={change}
          hint="Off: the service sees labels such as PERSON_1, and you still see the real names. Codes, departments and numbers are sent either way, and so is a first name or nickname someone types." />
      )}
    </Card>
  );
}

function SettingsForm({ saved, notice, setNotice, onSaved }) {
  const [form, setForm] = useState({
    office_start: saved.office_start.slice(0, 5),
    grace_minutes: String(saved.grace_minutes),
    half_day_hours: String(saved.half_day_hours),
    weekend_days: saved.weekend_days,
    office_lat: saved.office_lat ?? "",
    office_lng: saved.office_lng ?? "",
    radius_m: String(saved.radius_m),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bind = (key) => ({ id: key, value: form[key], onChange: (e) => { setForm({ ...form, [key]: e.target.value }); setNotice(""); } });

  function toggleDay(day) {
    const on = form.weekend_days.includes(day);
    if (!on && form.weekend_days.length >= 3) { setError("Choose at most 3 weekend days."); return; }
    setError("");
    setNotice("");
    setForm({ ...form, weekend_days: on ? form.weekend_days.filter((d) => d !== day) : [...form.weekend_days, day].sort() });
  }

  function locate() {
    setError("");
    if (!navigator.geolocation) { setError("This browser cannot share its location."); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => setForm((f) => ({ ...f, office_lat: p.coords.latitude.toFixed(6), office_lng: p.coords.longitude.toFixed(6) })),
      () => setError("The location could not be read. Allow location access, or type the numbers."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function save(e) {
    e.preventDefault();
    if ((form.office_lat === "") !== (form.office_lng === "")) { setError("Fill in both latitude and longitude, or neither."); return; }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/settings", {
        method: "PUT",
        body: {
          office_start: form.office_start,
          grace_minutes: Number(form.grace_minutes),
          half_day_hours: Number(form.half_day_hours),
          weekend_days: form.weekend_days,
          office_lat: form.office_lat === "" ? null : Number(form.office_lat),
          office_lng: form.office_lng === "" ? null : Number(form.office_lng),
          radius_m: Number(form.radius_m),
        },
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const [h, m] = form.office_start.split(":").map(Number);
  const lateAfter = Number.isFinite(h) ? new Date(2000, 0, 1, h, m + Number(form.grace_minutes || 0)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";

  return (
    <form onSubmit={save} className="space-y-space-lg">
      <PageHeader title="Company settings" subtitle={saved.updated_at ? `Last changed ${timeAgo(saved.updated_at)}. Every change is recorded in the audit log.` : "These are the starting values. Every change is recorded in the audit log."}>
        <Button icon="check_circle" disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
      </PageHeader>
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}
      {error && <Alert onClose={() => setError("")}>{error}</Alert>}

      <Card title="Working hours" subtitle="Used when people check in and out. Days already recorded keep their marks.">
        <div className="grid gap-space-md sm:grid-cols-3">
          <Field label="Office starts at" type="time" {...bind("office_start")} required />
          <Field label="Grace time (minutes)" type="number" min={0} max={120} step={1} {...bind("grace_minutes")} required
            hint={lateAfter && `Check-ins after ${lateAfter} are late.`} />
          <Field label="Half day below (hours)" type="number" min={0.5} max={12} step={0.5} {...bind("half_day_hours")} required
            hint="Shorter days count as half days in payroll." />
        </div>
      </Card>

      <Card title="Weekend days" subtitle="Not counted as working days in attendance, leave or payroll. Recalculate payroll drafts after a change.">
        <div role="group" aria-label="Weekend days" className="flex flex-wrap gap-space-sm">
          {DAYS.map((name, day) => {
            const on = form.weekend_days.includes(day);
            return (
              <button key={name} type="button" aria-pressed={on} onClick={() => toggleDay(day)}
                className={`rounded-lg border px-4 py-2 text-title-sm transition-colors ${on ? "border-primary bg-primary text-on-primary" : "border-on-surface/15 text-on-surface hover:bg-surface-container-low"}`}>
                {name}
              </button>
            );
          })}
        </div>
        <p className="mt-space-sm text-body-sm text-on-surface-variant">{form.weekend_days.length === 0 ? "No weekend: every day is a working day." : `${form.weekend_days.length} of at most 3 days chosen.`}</p>
      </Card>

      <Card title="Office location" subtitle="Saved for location-checked attendance, which is not switched on yet. Optional."
        action={<Button type="button" variant="secondary" icon="my_location" onClick={locate}>Use my location</Button>}>
        <div className="grid gap-space-md sm:grid-cols-3">
          <Field label="Latitude" type="number" min={-90} max={90} step="any" {...bind("office_lat")} placeholder="24.860700" />
          <Field label="Longitude" type="number" min={-180} max={180} step="any" {...bind("office_lng")} placeholder="67.001100" />
          <Field label="Allowed distance (metres)" type="number" min={10} max={5000} step={1} {...bind("radius_m")} required />
        </div>
      </Card>
    </form>
  );
}
