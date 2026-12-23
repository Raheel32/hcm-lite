import { useState } from "react";
import { download } from "../api/download.js";
import { Button } from "./ui.jsx";

export default function DownloadButton({ path, filename, label, variant = "secondary", icon = "download" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    try {
      await download(path, filename);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button type="button" variant={variant} icon={icon} disabled={busy} onClick={run}>{busy ? "Preparing…" : label}</Button>
      {error && <span role="alert" className="text-body-sm text-error">{error}</span>}
    </span>
  );
}
