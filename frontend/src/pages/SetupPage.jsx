import { useState } from "react";
import { api } from "../api/client.js";
import { Alert, Button, Check, Field, Icon, Logo } from "../components/ui.jsx";

// First-run setup: creates the company and the first Admin. The server allows this only once.
export default function SetupPage({ onDone }) {
  const [form, setForm] = useState({ company_name: "", admin_email: "", admin_password: "", confirm: "", token: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const longEnough = form.admin_password.length >= 12;
  const matches = form.confirm.length > 0 && form.admin_password === form.confirm;

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (!matches) { setError("The two passwords do not match."); return; }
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
    <main className="flex min-h-screen flex-col items-center px-space-md py-space-xl">
      <div className="mb-space-lg flex flex-col items-center gap-space-sm">
        <Logo />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary-fixed px-3 py-1 text-label-md text-on-secondary-fixed-variant">
          <Icon name="new_releases" className="text-[16px]" />
          First-run setup
        </span>
      </div>

      <form onSubmit={submit} className="w-full max-w-2xl space-y-space-lg rounded-xl bg-surface-container-lowest p-space-lg shadow-card sm:p-space-xl">
        <div className="flex items-start justify-between gap-space-md">
          <div>
            <h1 className="text-headline-md text-on-surface">Set up your organization</h1>
            <p className="mt-1 text-body-md text-on-surface-variant">
              Create your company and its first Admin. This runs once; after that, the Admin adds HR, and HR adds employees.
            </p>
          </div>
          <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface-container text-primary sm:flex">
            <Icon name="domain" className="text-[24px]" />
          </div>
        </div>

        <section className="space-y-space-md">
          <h2 className="flex items-center gap-2 text-title-md text-on-surface">
            <Icon name="corporate_fare" className="text-[20px] text-primary" /> Organization
          </h2>
          <Field id="company" label="Company name" value={form.company_name} onChange={set("company_name")} required minLength={2} maxLength={200} />
        </section>

        <section className="space-y-space-md">
          <h2 className="flex items-center gap-2 text-title-md text-on-surface">
            <Icon name="admin_panel_settings" className="text-[20px] text-primary" /> Admin account
          </h2>
          <Field id="email" label="Admin work email" type="email" icon="mail" autoComplete="username"
            value={form.admin_email} onChange={set("admin_email")} required />
          <div className="grid gap-space-md sm:grid-cols-2">
            <Field id="password" label="Password" type="password" autoComplete="new-password"
              value={form.admin_password} onChange={set("admin_password")} required minLength={12} maxLength={128} />
            <Field id="confirm" label="Confirm password" type="password" autoComplete="new-password"
              value={form.confirm} onChange={set("confirm")} required />
          </div>
          <ul className="grid gap-2 rounded-lg bg-surface-container-low p-space-md sm:grid-cols-2">
            <Check ok={longEnough}>At least 12 characters</Check>
            <Check ok={matches}>Both passwords match</Check>
            <li className="text-body-sm text-on-surface-variant sm:col-span-2">
              A long passphrase works best, and spaces are fine. Common passwords, or ones that contain your email name or the company name, are refused.
            </li>
          </ul>
        </section>

        <section className="space-y-space-md">
          <Field id="token" label="Setup token" type="password" icon="key" value={form.token} onChange={set("token")}
            hint="Needed only when SETUP_TOKEN is set on the server (always in production). Leave empty otherwise." />
        </section>

        {error && <Alert onClose={() => setError("")}>{error}</Alert>}

        <Button type="submit" size="lg" disabled={busy} iconRight={busy ? undefined : "rocket_launch"} className="w-full">
          {busy ? "Setting up…" : "Complete setup"}
        </Button>
      </form>
    </main>
  );
}
