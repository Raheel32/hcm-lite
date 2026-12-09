import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert, AuthCard, Button, Field } from "../components/ui.jsx";

// Shown on first login (temporary password) and reachable later from the account menu.
export default function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const forced = user?.must_change_password;

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (form.next !== form.confirm) { setError("The two new passwords do not match."); return; }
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
    <AuthCard
      title={forced ? "Choose your own password" : "Change password"}
      subtitle={forced ? "You signed in with a temporary password. Set a new one to continue." : "Other sessions will be signed out."}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field id="current" label={forced ? "Temporary password" : "Current password"} type="password" autoComplete="current-password" value={form.current} onChange={set("current")} required />
        <Field id="next" label="New password" type="password" autoComplete="new-password" value={form.next} onChange={set("next")} required minLength={12}
          hint="At least 12 characters. A long passphrase is best; spaces are fine." />
        <Field id="confirm" label="Confirm new password" type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} required />
        <Alert>{error}</Alert>
        <Button type="submit" disabled={busy} className="w-full">{busy ? "Saving…" : "Save password"}</Button>
        {forced
          ? <Button type="button" variant="ghost" className="w-full" onClick={logout}>Sign out</Button>
          : <Button type="button" variant="ghost" className="w-full" onClick={() => navigate(-1)}>Cancel</Button>}
      </form>
    </AuthCard>
  );
}
