import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert, Button, Check, Field, Icon, Logo } from "../components/ui.jsx";
import { ROLE_LABEL } from "../components/nav.js";
import { t } from "../i18n/index.js";

// 4-segment length meter: 12, 16, 20 and 24+ characters
function StrengthBar({ length }) {
  const filled = length >= 24 ? 4 : length >= 20 ? 3 : length >= 16 ? 2 : length >= 12 ? 1 : 0;
  const color = filled >= 3 ? "bg-primary" : filled >= 1 ? "bg-primary-container" : "";
  return (
    <div className="flex gap-1.5" aria-hidden="true">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= filled ? color : "bg-surface-container"}`} />
      ))}
    </div>
  );
}

// Shown on first login (temporary password) and reachable later from the account menu.
export default function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const forced = user?.must_change_password;

  const longEnough = form.next.length >= 12;
  const matches = form.confirm.length > 0 && form.next === form.confirm;
  const different = form.next.length > 0 && form.next !== form.current;

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (!matches) { setError("The two new passwords do not match."); return; }
    setBusy(true);
    try {
      await changePassword(form.current, form.next);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-space-md">
      <div className="w-full max-w-xl overflow-hidden rounded-xl bg-surface-container-lowest shadow-modal">
        <form onSubmit={submit} className="space-y-space-lg p-space-lg sm:p-10">
          <div className="flex items-center justify-between gap-2">
            <Logo />
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-container px-3 py-1 text-label-md text-on-surface">
              <Icon name="shield" className="text-[16px] text-primary" /> {t("Account security")}
            </span>
          </div>

          {forced && (
            <Alert tone="warning" title="Temporary password: choose your own to continue">
              You signed in with a one-time password. Set a permanent one to open your workspace.
            </Alert>
          )}

          <div className="space-y-2">
            <h1 className="text-headline-md text-on-surface">{t(forced ? "Set your password" : "Change password")}</h1>
            <span className="inline-flex flex-wrap items-center gap-2 rounded-full bg-surface-container-low px-3 py-1 text-body-md text-on-surface">
              <span className="h-2 w-2 rounded-full bg-primary" />
              <bdi>{user?.email}</bdi>
              <span className="text-outline">•</span>
              {t("Role: {role}", { role: t(ROLE_LABEL[user?.role]) })}
            </span>
          </div>

          <Field id="current" label={forced ? "Temporary password" : "Current password"} type="password"
            autoComplete="current-password" value={form.current} onChange={set("current")} required />

          <div className="space-y-2">
            <Field id="next" label="New password" type="password" autoComplete="new-password"
              value={form.next} onChange={set("next")} required minLength={12} maxLength={128} />
            <StrengthBar length={form.next.length} />
          </div>

          <ul className="space-y-2 rounded-lg bg-surface-container-low p-space-md">
            <Check ok={longEnough}>At least 12 characters (a long passphrase is best; spaces are fine)</Check>
            <Check ok={different}>Different from your current password</Check>
            <Check ok={matches}>Both new passwords match</Check>
          </ul>

          <Field id="confirm" label="Confirm new password" type="password" autoComplete="new-password"
            value={form.confirm} onChange={set("confirm")} required />

          {error && <Alert onClose={() => setError("")}>{error}</Alert>}

          <div className="space-y-space-sm">
            <Button type="submit" size="lg" disabled={busy} icon={busy ? undefined : "check_circle"} className="w-full">
              {busy ? "Saving…" : forced ? "Save password and continue" : "Save password"}
            </Button>
            {forced
              ? <Button type="button" variant="soft" size="lg" icon="logout" className="w-full" onClick={logout}>Log out</Button>
              : <Button type="button" variant="soft" size="lg" className="w-full" onClick={() => navigate(-1)}>Cancel</Button>}
          </div>
          {!forced && <p className="text-body-sm text-on-surface-variant">{t("Your other signed-in sessions will be signed out.")}</p>}
        </form>
        <div className="flex items-start gap-3 bg-surface-container-low px-space-lg py-space-md text-body-md text-on-surface-variant sm:px-10">
          <Icon name="support_agent" className="text-[20px] text-ai" />
          {t("Need help? Contact your HR team or Admin.")}
        </div>
      </div>
    </main>
  );
}
