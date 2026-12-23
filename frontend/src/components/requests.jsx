import { useState } from "react";
import { api } from "../api/client.js";
import { useApi } from "../api/useApi.js";
import { Avatar, Empty, LoadError, Pill } from "./cards.jsx";
import { Modal, Pager, TextArea } from "./forms.jsx";
import { Alert, Button } from "./ui.jsx";
import { t, tx } from "../i18n/index.js";

// Leave requests and attendance corrections share the same life: pending, then approved, rejected or cancelled.

const STATUS = {
  pending: ["amber", "Pending"],
  approved: ["teal", "Approved"],
  rejected: ["red", "Rejected"],
  cancelled: ["blue", "Cancelled"],
};
export const STATUS_OPTIONS = [...Object.entries(STATUS).map(([value, [, label]]) => ({ value, label })), { value: "", label: "All" }];

export function RequestStatus({ status }) {
  const [tone, label] = STATUS[status];
  return <Pill tone={tone}>{label}</Pill>;
}

// Pending | Approved | Rejected | Cancelled | All
export function StatusTabs({ value, onChange }) {
  return (
    <div role="group" aria-label={tx("Status")} className="flex flex-wrap gap-1">
      {STATUS_OPTIONS.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-2 text-title-sm transition-colors ${o.value === value ? "bg-primary text-on-primary" : "text-on-surface-variant hover:bg-surface-container-low"}`}>
          {tx(o.label)}
        </button>
      ))}
    </div>
  );
}

export function RequestRow({ person, title, detail, reason, status, comment, children }) {
  return (
    <li className="flex flex-wrap items-center gap-space-md border-t border-surface-container px-space-md py-3">
      {person && <span className="hidden sm:block"><Avatar name={person} /></span>}
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-title-sm text-on-surface [overflow-wrap:anywhere]">{title}</p>
        <p className="tabular text-body-md text-on-surface-variant">{detail}</p>
        <p className="line-clamp-2 text-body-sm text-on-surface-variant [overflow-wrap:anywhere]">{reason}</p>
        {comment && <p className="mt-1 text-body-sm text-on-surface [overflow-wrap:anywhere]">{t("HR note: {note}", { note: comment })}</p>}
      </div>
      <div className="flex items-center gap-space-sm">
        <RequestStatus status={status} />
        {children}
      </div>
    </li>
  );
}

const LIMIT = 20;

// A filtered, paged list from one endpoint. `version` goes up when something changed and the list must be read again.
export function RequestList({ path, query = "", empty, noun, renderItem }) {
  const [page, setPage] = useState({ query, offset: 0 });
  const offset = page.query === query ? page.offset : 0; // a new filter starts at the first page
  const { data, error, loading, reload } = useApi(`${path}?limit=${LIMIT}&offset=${offset}${query}`);

  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <p role="status" className="p-space-lg text-center text-on-surface-variant">{t("Loading…")}</p>;
  if (data.items.length === 0 && offset === 0) return <div className="border-t border-surface-container">{empty}</div>;
  return (
    <div aria-busy={loading}>
      <ul>{data.items.map(renderItem)}</ul>
      {data.items.length === 0 && <p className="p-space-lg text-center text-on-surface-variant">{t("This page is empty now.")}</p>}
      <Pager offset={offset} limit={LIMIT} total={Math.max(data.total, offset)} noun={noun} onChange={(o) => setPage({ query, offset: Math.max(0, o) })} />
    </div>
  );
}

// HR approves or rejects here. Without canDecide it only shows the details.
export function ReviewDialog({ title, subtitle, icon, path, canDecide, onDone, onClose, children }) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function decide(action) {
    const text = comment.trim();
    if (action === "reject" && text.length < 3) {
      setError("Write a short note so the employee knows why it was rejected.");
      document.getElementById("comment").focus();
      return;
    }
    setBusy(action);
    setError("");
    try {
      await api(`${path}/${action}`, { method: "POST", body: { comment: text || null } });
      onDone(action === "approve" ? "approved" : "rejected");
    } catch (err) {
      setError(err.message);
      setBusy("");
    }
  }

  return (
    <Modal title={title} subtitle={subtitle} icon={icon} onClose={onClose}>
      <div className="space-y-space-md p-space-lg">
        {children}
        {canDecide && (
          <TextArea id="comment" label="Note to the employee" hint="Needed to reject, optional to approve." rows={2} maxLength={500}
            value={comment} onChange={(e) => setComment(e.target.value)} />
        )}
        {error && <Alert>{error}</Alert>}
      </div>
      <div className="flex justify-end gap-space-sm bg-surface-container-low px-space-lg py-space-md">
        {canDecide ? (
          <>
            <Button type="button" variant="danger" disabled={Boolean(busy)} onClick={() => decide("reject")}>{busy === "reject" ? "Rejecting…" : "Reject"}</Button>
            <Button type="button" disabled={Boolean(busy)} onClick={() => decide("approve")}>{busy === "approve" ? "Approving…" : "Approve"}</Button>
          </>
        ) : <Button type="button" variant="secondary" data-cancel onClick={onClose}>Close</Button>}
      </div>
    </Modal>
  );
}

// Label and value pairs inside a dialog
export function Facts({ rows }) {
  // An amount ("PKR 330,000.00", written with a fixed space) stays on one line, and its label wraps instead
  const amount = (value) => typeof value === "string" && value.includes("\u00a0");
  return (
    <dl className="divide-y divide-surface-container rounded-lg bg-surface-container-low px-space-md">
      {rows.filter(Boolean).map(([label, value], i) => (
        <div key={typeof label === "string" ? label : i} className="flex justify-between gap-space-md py-2.5">
          <dt className={`text-body-md text-on-surface-variant ${amount(value) ? "min-w-0 [overflow-wrap:anywhere]" : "shrink-0"}`}>{tx(label)}</dt>
          <dd className={`tabular text-end text-title-sm text-on-surface ${amount(value) ? "shrink-0 whitespace-nowrap" : "min-w-0 [overflow-wrap:anywhere]"}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EmptyRequests({ icon, status, children }) {
  return status === "pending" ? <Empty icon="check_circle" title="Nothing is waiting">{children}</Empty> : <Empty icon={icon} title="No requests here" />;
}
