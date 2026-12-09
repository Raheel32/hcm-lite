import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert, AuthCard, Button, Field } from "../components/ui.jsx";

export default function LoginPage({ setupEmail = "" }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(setupEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const me = await login(email, password);
      navigate(me.must_change_password ? "/change-password" : "/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Sign in" subtitle="HCM Lite for Admin, HR and Employees">
      <form onSubmit={submit} className="space-y-4">
        {setupEmail && <Alert tone="success">Setup complete. Sign in with your new Admin account.</Alert>}
        <Field id="email" label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field id="password" label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Alert>{error}</Alert>
        <Button type="submit" disabled={busy} className="w-full">{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
    </AuthCard>
  );
}
