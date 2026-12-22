import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setToken } from "../api/client.js";
import { useApi } from "../api/useApi.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert, Button, Field, FullPageMessage, Icon, Logo } from "../components/ui.jsx";

const post = (path, body) => api(`/auth/mfa/${path}`, { method: "POST", body });

// Two-step login for the Admin. Also the only page they can open while it is required and not set up yet.
export default function TwoStepPage() {
  const { user, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const forced = user.mfa_setup_required; // turning it off can make this true again, so onOff reads the user anew
  const status = useApi("/auth/mfa");
  const [codes, setCodes] = useState(null); // recovery codes, shown once
  const [notice, setNotice] = useState("");

  async function finish() {
    setCodes(null);
    if (forced) {
      await refresh(); // the server now lets this Admin in
      navigate("/", { replace: true });
    } else status.reload();
  }

  if (status.error) return <FullPageMessage>{status.error.message}</FullPageMessage>;
  if (!status.data) return <FullPageMessage>Loading…</FullPageMessage>;

  return (
    <main className="flex min-h-screen items-center justify-center p-space-md">
      <div className="w-full max-w-xl space-y-space-lg rounded-xl bg-surface-container-lowest p-space-lg shadow-modal sm:p-10">
        <div className="flex items-center justify-between gap-2">
          <Logo />
          <span className="inline-flex items-center gap-1 rounded-full bg-surface-container px-3 py-1 text-label-md text-on-surface">
            <Icon name="shield" className="text-[16px] text-primary" /> Account security
          </span>
        </div>
        <div>
          <h1 className="text-headline-md text-on-surface">Two-step login</h1>
          <p className="mt-1 text-body-md text-on-surface-variant">After your password, you also enter a 6-digit code from an app on your phone. A stolen password is then not enough to get in.</p>
        </div>
        {forced && !codes && <Alert tone="warning" title="Set this up to continue">The Admin account needs two-step login on this system.</Alert>}
        {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}

        {codes ? <RecoveryCodes codes={codes} onDone={finish} />
          : status.data.enabled ? <Manage left={status.data.recovery_codes_left} onCodes={setCodes} onOff={() => { setNotice("Two-step login is off."); status.reload(); refresh(); }} />
          : <TurnOn email={user.email} onCodes={(c) => { setNotice(""); setCodes(c); }} />}

        {!codes && (forced
          ? <Button variant="soft" icon="logout" className="w-full" onClick={logout}>Log out</Button>
          : <Button variant="soft" className="w-full" onClick={() => navigate("/")}>Back to the dashboard</Button>)}
      </div>
    </main>
  );
}

export function CodeField({ value, onChange, label = "6-digit code", hint, recovery = false }) {
  return (
    <Field id="code" label={label} hint={hint} value={value} onChange={(e) => onChange(e.target.value)} required
      minLength={6} maxLength={recovery ? 20 : 7} inputMode={recovery ? "text" : "numeric"} autoComplete="one-time-code" autoFocus />
  );
}

function useForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = (action) => async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

function TurnOn({ email, onCodes }) {
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState(null); // { secret, qr_svg }
  const [code, setCode] = useState("");
  const { busy, error, submit } = useForm();

  if (!setup) {
    return (
      <form className="space-y-space-md" onSubmit={submit(async () => setSetup(await post("setup", { password })))}>
        <p className="text-body-md text-on-surface">You need an authenticator app, such as Google Authenticator, Microsoft Authenticator or Authy.</p>
        <Field id="password" label="Your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <Alert>{error}</Alert>}
        <Button size="lg" className="w-full" disabled={busy}>{busy ? "Checking…" : "Start"}</Button>
      </form>
    );
  }
  return (
    <form className="space-y-space-md" onSubmit={submit(async () => {
      const done = await post("enable", { code });
      setToken(done.access_token); // turning it on ended every earlier session, this one too
      onCodes(done.recovery_codes);
    })}>
      <ol className="list-decimal space-y-space-md pl-5 text-body-md text-on-surface">
        <li>
          Scan this with the app:
          {/* As an image, so the drawing can never run anything */}
          <img src={`data:image/svg+xml;utf8,${encodeURIComponent(setup.qr_svg)}`} alt="QR code for the authenticator app" className="mt-2 h-48 w-48 rounded-lg border border-on-surface/15" />
          <details className="mt-2 text-body-sm text-on-surface-variant">
            <summary className="cursor-pointer">Cannot scan it?</summary>
            Add an account by hand for {email} with this key: <code className="select-all [overflow-wrap:anywhere]">{setup.secret.match(/.{1,4}/g).join(" ")}</code>
          </details>
        </li>
        <li>Enter the code the app shows now.</li>
      </ol>
      <CodeField value={code} onChange={setCode} />
      {error && <Alert>{error}</Alert>}
      <Button size="lg" className="w-full" disabled={busy}>{busy ? "Checking…" : "Turn on two-step login"}</Button>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch { /* clipboard blocked: the codes can still be selected */ }
  }
  return (
    <div className="space-y-space-md">
      <Alert tone="success" title="Two-step login is on">Save these recovery codes. If you lose your phone, each one lets you in once.</Alert>
      <ul className="tabular grid select-all grid-cols-1 gap-2 rounded-lg bg-surface-container-low p-space-md font-mono text-body-md sm:grid-cols-2">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <Button type="button" variant="secondary" icon={copied ? "check_circle" : "content_copy"} onClick={copy}>{copied ? "Copied" : "Copy all"}</Button>
      <p className="text-body-md text-on-surface-variant">They are shown only now. Keep them somewhere other than this phone or computer, for example on paper or in a password manager.</p>
      <label className="flex items-center gap-2 text-body-md text-on-surface">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved these codes
      </label>
      <Button size="lg" className="w-full" disabled={!saved} onClick={onDone}>Continue</Button>
    </div>
  );
}

function Manage({ left, onCodes, onOff }) {
  const [mode, setMode] = useState(""); // "codes" | "off"
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const { busy, error, submit } = useForm();

  if (!mode) {
    return (
      <div className="space-y-space-md">
        <Alert tone="success" title="Two-step login is on">{left} of 10 recovery codes left.</Alert>
        <div className="flex flex-wrap gap-space-sm">
          <Button variant="secondary" icon="refresh" onClick={() => setMode("codes")}>New recovery codes</Button>
          <Button variant="secondary" onClick={() => setMode("off")}>Turn off</Button>
        </div>
        <p className="text-body-sm text-on-surface-variant">New phone? Turn it off, then turn it on again with the new phone.</p>
      </div>
    );
  }
  const off = mode === "off";
  return (
    <form className="space-y-space-md" onSubmit={submit(async () => {
      if (off) {
        setToken((await post("disable", { password, code })).access_token);
        onOff();
      } else onCodes((await post("recovery-codes", { code })).recovery_codes);
    })}>
      <p className="text-body-md text-on-surface">{off ? "Your password alone will then be enough to sign in as Admin." : "The old recovery codes stop working."}</p>
      {off && <Field id="password" label="Your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
      <CodeField recovery value={code} onChange={setCode} label="Code from the app, or a recovery code" />
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap gap-space-sm">
        <Button variant={off ? "danger" : "primary"} disabled={busy}>{busy ? "Checking…" : off ? "Turn off two-step login" : "Make new codes"}</Button>
        <Button type="button" variant="secondary" onClick={() => setMode("")}>Cancel</Button>
      </div>
    </form>
  );
}
