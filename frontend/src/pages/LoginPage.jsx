import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert, Button, Field, Icon, Logo } from "../components/ui.jsx";

// What the app really does: no invented numbers or certifications on the sign-in page
const FEATURES = [
  { icon: "co_present", title: "Attendance and leave, by the rules", text: "Late and half-day marks, working-day leave balances and approvals." },
  { icon: "receipt_long", title: "Payroll drafts with payslips", text: "Monthly runs with deductions and tax slab, locked once the Admin finalizes." },
  { icon: "verified_user", title: "Role-based access and audit log", text: "Admin, HR and Employee each see only their own scope, and every change is recorded." },
];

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
    <main className="flex min-h-screen items-center justify-center p-space-md sm:p-space-xl">
      <div className="grid w-full max-w-5xl grid-cols-1 overflow-hidden rounded-xl bg-surface-container-lowest shadow-modal lg:grid-cols-12">
        {/* Brand panel */}
        <section className="relative hidden flex-col justify-between overflow-hidden bg-inverse-surface p-space-xl text-inverse-on-surface lg:col-span-5 lg:flex">
          <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-primary/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -right-16 h-80 w-80 rounded-full bg-secondary/20 blur-3xl" />
          <div className="relative z-10 flex flex-col gap-space-lg">
            <Logo dark subtitle="People operations" />
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-secondary-container/30 px-3 py-1 text-label-md text-secondary-fixed">
              <Icon name="auto_awesome" filled className="text-[16px]" />
              AI assistant included
            </span>
            <h1 className="text-headline-lg text-white">HR, attendance and payroll in one place</h1>
            <ul className="mt-space-sm space-y-space-lg">
              {FEATURES.map((f) => (
                <li key={f.title} className="flex gap-space-md">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-primary-fixed-dim">
                    <Icon name={f.icon} className="text-[22px]" />
                  </div>
                  <div>
                    <p className="text-title-md text-white">{f.title}</p>
                    <p className="text-body-md text-outline-variant">{f.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Form */}
        <section className="flex flex-col justify-center gap-space-lg p-space-lg sm:p-space-xl lg:col-span-7 lg:px-16 lg:py-16">
          <div className="lg:hidden"><Logo /></div>
          <div>
            <h2 className="text-headline-md text-on-surface">Sign in to HCM Lite</h2>
            <p className="mt-1 text-body-lg text-on-surface-variant">Enter your work email and password to open your dashboard.</p>
          </div>

          {setupEmail && <Alert tone="success" title="Setup complete">Sign in with the Admin account you just created.</Alert>}
          {error && <Alert onClose={() => setError("")}>{error}</Alert>}

          <form onSubmit={submit} className="space-y-space-md">
            <Field id="email" label="Work email" type="email" icon="mail" autoComplete="username"
              placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <Field id="password" label="Password" type="password" icon="lock" autoComplete="current-password"
              value={password} onChange={(e) => setPassword(e.target.value)} required />
            <Button type="submit" size="lg" disabled={busy} iconRight={busy ? undefined : "arrow_forward"} className="w-full">
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </form>

          <Alert tone="info" title="First time signing in?">
            Use the temporary password you were given. You will be asked to choose your own right after.
            Forgot your password? Ask your HR team or Admin to reset it.
          </Alert>
        </section>
      </div>
    </main>
  );
}
