import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client.js";
import { saveFile } from "../../api/download.js";
import { Card, PageHeader } from "../../components/cards.jsx";
import DownloadButton from "../../components/DownloadButton.jsx";
import { TD, TH } from "../../components/forms.jsx";
import { Alert, Button } from "../../components/ui.jsx";
import { formatMoney, plural } from "../../lib/format.js";
import { BackLink } from "./shared.jsx";

const MAX_BYTES = 500_000;

// Excel saves "CSV UTF-8" or, in its older "CSV" format, Windows-1252
async function readText(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export default function ImportPage() {
  const navigate = useNavigate();
  const picker = useRef(null);
  const [file, setFile] = useState(null); // { name, csv }
  const [check, setCheck] = useState(null);
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function choose(e) {
    const picked = e.target.files[0];
    e.target.value = ""; // so the same file can be chosen again after it was corrected
    if (!picked) return;
    setError("");
    setCheck(null);
    setFile(null);
    if (/\.xlsx?$/i.test(picked.name)) { setError("This is an Excel workbook. In Excel, choose File, Save As, and pick “CSV UTF-8”."); return; }
    if (picked.size > MAX_BYTES) { setError("This file is too large. Split it into files of up to 200 employees."); return; }
    setBusy("check");
    try {
      const csv = await readText(picked);
      const result = await api("/employees/import/preview", { method: "POST", body: { csv } });
      setFile({ name: picked.name, csv });
      setCheck(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setBusy("save");
    setError("");
    try {
      setCreated((await api("/employees/import", { method: "POST", body: { csv: file.csv } })).created);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  if (created) return <Imported created={created} onDone={() => navigate("/employees")} />;
  const bad = check ? check.total - check.valid : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-space-lg">
      <BackLink to="/employees">Employee directory</BackLink>
      <PageHeader title="Import employees" subtitle="Register up to 200 people from one CSV file. Each person also gets a login." />

      <Card title="1. Prepare the file" subtitle="The template has all the headings. Fill in one row per employee in Excel or Google Sheets.">
        <ul className="mb-space-md list-disc space-y-1 pl-5 text-body-md text-on-surface-variant">
          <li>Needed: full_name, email, department, designation, join_date and basic_salary (the basic pay per month). The other columns are optional.</li>
          <li>Departments and designations must already exist in Organization Setup, with the same names.</li>
          <li>Write dates as year-month-day, like 2026-12-23. In Excel, save as “CSV UTF-8”.</li>
        </ul>
        <div className="flex"><DownloadButton path="/employees/import/template" filename="employees-template.csv" label="Download template" /></div>
      </Card>

      <Card title="2. Check the file" subtitle="Nothing is saved yet.">
        <input ref={picker} type="file" accept=".csv,text/csv" aria-label="CSV file" className="hidden" onChange={choose} />
        <div className="flex flex-wrap items-center gap-space-sm">
          <Button type="button" variant={check ? "secondary" : "primary"} icon="table_rows" disabled={Boolean(busy)} onClick={() => picker.current.click()}>
            {busy === "check" ? "Checking…" : check ? "Choose another file" : "Choose CSV file"}
          </Button>
          {file && <span className="text-body-md text-on-surface-variant [overflow-wrap:anywhere]">{file.name}</span>}
        </div>
        {error && <div className="mt-space-md"><Alert>{error}</Alert></div>}
        {check && (
          <div className="mt-space-md space-y-space-md">
            {bad === 0
              ? <Alert tone="success">{plural(check.total, "row")} checked, no problems found.</Alert>
              : <Alert tone="warning" title={`${bad} of ${plural(check.total, "row")} ${bad === 1 ? "needs" : "need"} a correction`}>Correct them in your file and choose it again. Nobody is imported until every row is right.</Alert>}
            {check.ignored_columns.length > 0 && <Alert tone="info">These columns are not used: {check.ignored_columns.join(", ")}.</Alert>}
            <Preview rows={check.rows} />
          </div>
        )}
      </Card>

      {check && bad === 0 && (
        <div className="flex justify-end">
          <Button icon="person_add" disabled={Boolean(busy)} onClick={save}>{busy === "save" ? "Importing…" : `Import ${plural(check.total, "employee")}`}</Button>
        </div>
      )}
    </div>
  );
}

function Preview({ rows }) {
  // Rows with problems first: in a long file they are the ones to look at
  const sorted = [...rows].sort((a, b) => (b.errors.length > 0) - (a.errors.length > 0) || a.line - b.line);
  return (
    <div className="overflow-hidden rounded-lg border border-on-surface/10">
      <table className="w-full table-fixed text-body-md">
        <thead className="bg-surface-container-low">
          <tr>
            <th className={`${TH} w-16`}>Row</th>
            <th className={TH}>Employee</th>
            <th className={`${TH} hidden md:table-cell`}>Job</th>
            <th className={`${TH} hidden w-32 lg:table-cell`}>Joining</th>
            <th className={`${TH} hidden w-36 text-right sm:table-cell`}>Basic salary</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.line} className={`border-t border-surface-container ${r.errors.length ? "bg-error-container/30" : ""}`}>
              <td className={`${TD} tabular align-top text-on-surface-variant`}>{r.line}</td>
              <td className={`${TD} align-top`}>
                <span className="block text-title-sm text-on-surface [overflow-wrap:anywhere]">{r.full_name || "No name"}</span>
                <span className="block text-body-sm text-on-surface-variant [overflow-wrap:anywhere]">{r.email || "No email"}</span>
                {r.errors.length > 0 && <ul className="mt-1 list-disc pl-4 text-body-sm text-error [overflow-wrap:anywhere]">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
              </td>
              <td className={`${TD} hidden align-top [overflow-wrap:anywhere] md:table-cell`}>{r.designation}<span className="block text-body-sm text-on-surface-variant">{r.department}</span></td>
              <td className={`${TD} tabular hidden align-top lg:table-cell`}>{r.join_date}</td>
              <td className={`${TD} tabular hidden text-right align-top sm:table-cell`}>{formatMoney(r.basic_salary)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The temporary passwords exist only in this answer: the server keeps just hashes of them
function Imported({ created, onDone }) {
  const [saved, setSaved] = useState(false);
  function save() {
    // The quote in front keeps a spreadsheet from running a name that starts like a formula
    const name = (text) => `"${/^[=+\-@]/.test(text) ? "'" : ""}${text.replaceAll('"', '""')}"`;
    const lines = created.map((c) => [c.employee_code, name(c.full_name), c.email, c.temporary_password].join(","));
    saveFile(new Blob([`\ufeffemployee_code,full_name,email,temporary_password\r\n${lines.join("\r\n")}\r\n`], { type: "text/csv" }), "temporary-passwords.csv");
    setSaved(true);
  }
  return (
    <div className="mx-auto max-w-3xl space-y-space-lg">
      <PageHeader title="Employees imported" subtitle={`${plural(created.length, "employee")} registered, each with a login.`} />
      <Alert tone="warning" title="These passwords are shown only once">
        Give each person theirs privately. They choose their own when they first sign in. If you save the file, delete it once everyone has signed in.
      </Alert>
      <div className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card">
        <table className="w-full table-fixed text-body-md">
          <thead className="bg-surface-container-low"><tr><th className={TH}>Employee</th><th className={TH}>Temporary password</th></tr></thead>
          <tbody>
            {created.map((c) => (
              <tr key={c.employee_code} className="border-t border-surface-container">
                <td className={TD}>
                  <span className="block text-title-sm text-on-surface [overflow-wrap:anywhere]">{c.full_name} <span className="tabular text-label-sm text-on-surface-variant">{c.employee_code}</span></span>
                  <span className="block text-body-sm text-on-surface-variant [overflow-wrap:anywhere]">{c.email}</span>
                </td>
                <td className={TD}><code className="select-all [overflow-wrap:anywhere]">{c.temporary_password}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap justify-end gap-space-sm">
        <Button variant={saved ? "secondary" : "primary"} icon="download" onClick={save}>Save as a file</Button>
        <Button variant={saved ? "primary" : "secondary"} onClick={onDone}>Go to the directory</Button>
      </div>
    </div>
  );
}
