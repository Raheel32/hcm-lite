import { useState } from "react";
import { api } from "../api/client.js";
import { Alert, AuthCard, Button, Field } from "../components/ui.jsx";

// First-run setup: creates the company and the first Admin. The server allows this only once.
export default function SetupPage({ onDone }) {
  const [form, setForm] = useState({ company_name: "", admin_email: "", admin_password: "", confirm: "", token: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (form.admin_password !== form.confirm) { setError("The two passwords do not match."); return; }
    setBusy(true);
    try {
      await api("/setup", {
        method: "POST",
        body: { company_name: form.company_name, admin_email: form.admin_email, admin_password: form.admin_password },
        headers: form.token ? { "x-setup-token": form.token } : {},
      });
      onDone(form.admin_email); // the app then shows the login screen
    } catch (err) {
      if (err.status === 409) { onDone(); return; } // someone already finished setup
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Set up HCM Lite" subtitle="Create your company and the first Admin account. This runs only once.">
      <form onSubmit={submit} className="space-y-4">
        <Field id="company" label="Company name" value={form.company_name} onChange={set("company_name")} required minLength={2} />
        <Field id="email" label="Admin email" type="email" autoComplete="username" value={form.admin_email} onChange={set("admin_email")} required />
        <Field id="password" label="Admin password" type="password" autoComplete="new-password" value={form.admin_password} onChange={set("admin_password")} required minLength={12}
          hint="At least 12 characters. A long passphrase is best; spaces are fine." />
        <Field id="confirm" label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} required />
        <Field id="token" label="Setup token" type="password" value={form.token} onChange={set("token")}
          hint="Only needed if SETUP_TOKEN is set on the server (always in production)." />
        <Alert>{error}</Alert>
        <Button type="submit" disabled={busy} className="w-full">{busy ? "Setting up…" : "Create company"}</Button>
      </form>
    </AuthCard>
  );
}
