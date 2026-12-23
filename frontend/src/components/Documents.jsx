import { useRef, useState } from "react";
import { api } from "../api/client.js";
import { useApi } from "../api/useApi.js";
import { ltr, t } from "../i18n/index.js";
import { formatDay } from "../lib/format.js";
import { Card, Empty } from "./cards.jsx";
import DownloadButton from "./DownloadButton.jsx";
import { ConfirmDialog, IconButton, Modal, ModalActions, SelectField } from "./forms.jsx";
import { Alert, Button, Field, Icon } from "./ui.jsx";

const KINDS = { contract: "Contract", id_card: "ID card", certificate: "Certificate", other: "Other" };
const MAX_BYTES = 2_000_000;
const size = (bytes) => ltr(bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

// The files of one employee. `path` lists them; HR also adds and deletes (employeeId and canEdit).
export default function Documents({ path, employeeId, canEdit = false, title, subtitle, empty }) {
  const { data, error, reload } = useApi(path);
  const [dialog, setDialog] = useState(null); // "add" | a document to delete
  const [notice, setNotice] = useState("");
  const done = (message) => { setDialog(null); setNotice(message); reload(); };

  return (
    <Card title={title} subtitle={subtitle}
      action={canEdit && data && <Button type="button" variant="secondary" icon="add" className="shrink-0 whitespace-nowrap" onClick={() => { setNotice(""); setDialog("add"); }}>Add</Button>}>
      {notice && <div className="mb-space-md"><Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert></div>}
      {error ? <Empty icon="error" title="Could not load the documents">{error.message}</Empty> : data && (
        data.items.length === 0 ? <Empty icon="description" title="No documents yet">{empty}</Empty> : (
          <ul className="space-y-space-sm">
            {data.items.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-space-sm rounded-lg bg-surface-container-low p-space-md">
                <Icon name="description" className="text-primary" />
                <div className="min-w-0 flex-1 basis-40">
                  <p dir="auto" className="text-start text-title-sm text-on-surface [overflow-wrap:anywhere]">{d.title}</p>
                  <p className="text-body-sm text-on-surface-variant">{t(KINDS[d.kind])} · {size(d.size)} · {formatDay(d.created_at.slice(0, 10), { day: "numeric", month: "short", year: "numeric" })}</p>
                </div>
                <DownloadButton path={`/documents/${d.id}/file`} filename="document" label="Download" />
                {canEdit && <IconButton icon="delete" danger label={`Delete ${d.title}`} onClick={() => { setNotice(""); setDialog(d); }} />}
              </li>
            ))}
          </ul>
        )
      )}
      {dialog === "add" && <AddDocument employeeId={employeeId} onClose={() => setDialog(null)} onSaved={(d) => done(`${d.title} was added. The employee was told.`)} />}
      {dialog?.id && <DeleteDocument doc={dialog} onClose={() => setDialog(null)} onDeleted={() => done(`${dialog.title} was deleted.`)} />}
    </Card>
  );
}

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}

function AddDocument({ employeeId, onClose, onSaved }) {
  const picker = useRef(null);
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({ kind: "contract", title: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function choose(e) {
    const picked = e.target.files[0];
    e.target.value = "";
    if (!picked) return;
    if (picked.size > MAX_BYTES) { setError("The file is too large. The limit is 2 MB."); return; }
    setError("");
    setFile(picked);
    if (!form.title) setForm({ ...form, title: picked.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 100) });
  }

  async function save(e) {
    e.preventDefault();
    if (!file) { setError("Choose a file."); return; }
    setBusy(true);
    setError("");
    try {
      onSaved(await api(`/employees/${employeeId}/documents`, { method: "POST", body: { ...form, content: await readBase64(file) } }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Add a document" subtitle="HR, the Admin and this employee can open it." icon="description" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <input ref={picker} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" aria-label="Document file" className="hidden" onChange={choose} />
          <div className="flex flex-wrap items-center gap-space-sm">
            <Button type="button" variant="secondary" icon="description" onClick={() => picker.current.click()}>{file ? "Choose another file" : "Choose file"}</Button>
            <span className="min-w-0 text-body-md text-on-surface-variant [overflow-wrap:anywhere]">{file ? `${file.name} (${size(file.size)})` : "PDF, JPG or PNG, up to 2 MB"}</span>
          </div>
          <SelectField id="kind" label="Type" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))} />
          <Field id="title" label="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required minLength={2} maxLength={100} autoComplete="off" placeholder="Work contract 2026" />
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Add document" busyLabel="Uploading…" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function DeleteDocument({ doc, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(`/documents/${doc.id}`, { method: "DELETE" });
      onDeleted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title={`Delete ${doc.title}?`} label="Delete document" busyLabel="Deleting…" busy={busy} error={error} onConfirm={remove} onClose={onClose}>
      The file is removed for everyone and cannot be brought back.
    </ConfirmDialog>
  );
}
