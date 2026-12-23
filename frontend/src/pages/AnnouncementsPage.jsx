import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client.js";
import { useApi } from "../api/useApi.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Card, Empty, LoadError, PageHeader, Pill } from "../components/cards.jsx";
import { CheckField, ConfirmDialog, Modal, ModalActions, Pager, TextArea } from "../components/forms.jsx";
import { Alert, Button, Field, Icon } from "../components/ui.jsx";
import { formatDay, timeAgo, toDay } from "../lib/format.js";
import { ltr, t, tx } from "../i18n/index.js";

const LIMIT = 10;
const LONG = { day: "numeric", month: "long", year: "numeric" };

// Company posts for everyone, and each person's own notifications
export default function AnnouncementsPage() {
  const { user } = useAuth();
  const staff = user.role !== "employee";
  const [expired, setExpired] = useState(false);
  const [offset, setOffset] = useState(0);
  const [dialog, setDialog] = useState(null); // "new" or an announcement to delete
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const { data, error, loading, reload } = useApi(`/announcements?limit=${LIMIT}&offset=${offset}&include_expired=${expired}&v=${version}`);

  function done(message) {
    setDialog(null);
    setNotice(message);
    setOffset(0);
    setVersion((v) => v + 1);
  }

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Announcements" subtitle={staff ? "Posts for the whole company, and your notifications." : "Company news and your notifications."}>
        {staff && <Button icon="campaign" onClick={() => { setNotice(""); setDialog("new"); }}>New announcement</Button>}
      </PageHeader>
      {notice && <Alert tone="success" onClose={() => setNotice("")}>{notice}</Alert>}

      <div className="grid items-start gap-space-lg lg:grid-cols-3">
        <section className="space-y-space-md lg:col-span-2" aria-busy={loading}>
          {staff && (
            <label className="flex items-center gap-2 text-body-md text-on-surface-variant">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={expired} onChange={(e) => { setExpired(e.target.checked); setOffset(0); }} />
              Show expired posts too
            </label>
          )}
          {error ? <LoadError error={error} onRetry={reload} />
            : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">{t("Loading…")}</p>
            : data.items.length === 0 ? <Card><Empty icon="campaign" title="No announcements">{staff ? "Post the first one for everyone." : "News from HR and the Admin appears here."}</Empty></Card> : (
              <>
                {data.items.map((a) => (
                  <article key={a.id} className={`rounded-xl border-s-4 bg-surface-container-lowest p-space-lg shadow-card ${a.is_active ? "border-primary" : "border-outline-variant opacity-75"}`}>
                    <div className="flex items-start justify-between gap-space-md">
                      <div className="min-w-0">
                        <h2 dir="auto" className="text-title-md text-on-surface [overflow-wrap:anywhere]">{a.title}</h2>
                        <p className="text-body-sm text-on-surface-variant">
                          <bdi>{a.posted_by.email}</bdi> · {timeAgo(a.created_at)}
                          {a.expires_on && ` · ${t(a.is_active ? "until {date}" : "ended {date}", { date: formatDay(a.expires_on, LONG) })}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-space-sm">
                        {!a.is_active && <Pill tone="blue">Expired</Pill>}
                        {(user.role === "admin" || (staff && a.posted_by.email === user.email)) && (
                          <button type="button" aria-label={`Delete ${a.title}`} title="Delete" onClick={() => { setNotice(""); setDialog(a); }}
                            className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container hover:text-error">
                            <Icon name="delete" className="text-[20px]" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p dir="auto" className="mt-space-sm whitespace-pre-line text-body-md text-on-surface [overflow-wrap:anywhere]">{a.body}</p>
                  </article>
                ))}
                <div className="overflow-hidden rounded-xl"><Pager offset={offset} limit={LIMIT} total={data.total} noun="announcement" onChange={(o) => { setOffset(o); window.scrollTo(0, 0); }} /></div>
              </>
            )}
        </section>
        <div className="space-y-space-lg">
          <Notifications />
          <EmailChoice />
        </div>
      </div>

      {dialog === "new" && <NewAnnouncement onClose={() => setDialog(null)} onPosted={(a) => done(`"${a.title}" was posted.`)} />}
      {dialog?.id && <DeleteAnnouncement item={dialog} onClose={() => setDialog(null)} onDeleted={() => done(`"${dialog.title}" was deleted.`)} />}
    </div>
  );
}

function NewAnnouncement({ onClose, onPosted }) {
  const [form, setForm] = useState({ title: "", body: "", expires_on: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bind = (key) => ({ id: key, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const later = new Date();
  later.setDate(later.getDate() + 365);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onPosted(await api("/announcements", { method: "POST", body: { ...form, expires_on: form.expires_on || null } }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="New announcement" subtitle="Everyone in the company sees it." icon="campaign" onClose={onClose}>
      <form onSubmit={save}>
        <div className="space-y-space-md p-space-lg">
          <Field label="Title" {...bind("title")} required minLength={3} maxLength={150} autoComplete="off" />
          <TextArea label="Message" {...bind("body")} required minLength={3} maxLength={2000} rows={6} hint={`${form.body.length} of 2000 characters. Line breaks are kept.`} />
          <Field label="Show until (optional)" type="date" {...bind("expires_on")} min={toDay(new Date())} max={toDay(later)} hint="Leave empty to keep it up until someone deletes it." />
          {error && <Alert>{error}</Alert>}
        </div>
        <ModalActions busy={busy} label="Post" busyLabel="Posting…" onCancel={onClose} />
      </form>
    </Modal>
  );
}

function DeleteAnnouncement({ item, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await api(`/announcements/${item.id}`, { method: "DELETE" });
      onDeleted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog title={`Delete "${item.title}"?`} label="Delete" busyLabel="Deleting…" busy={busy} error={error} onConfirm={confirm} onClose={onClose}>
      It disappears for everyone. This cannot be undone.
    </ConfirmDialog>
  );
}

// Only shown when this system can send emails
function EmailChoice() {
  const { data, reload } = useApi("/notifications/email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!data?.available) return null;
  async function change(e) {
    const enabled = e.target.checked;
    setBusy(true);
    setError("");
    try {
      await api("/notifications/email", { method: "PUT", body: { enabled } });
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Emails">
      {error && <div className="mb-space-md"><Alert>{error}</Alert></div>}
      <CheckField label="Email me about important news" checked={data.enabled} disabled={busy} onChange={change} hint={t("To {address}. Emails never show amounts or reasons.", { address: ltr(data.address) })} />
    </Card>
  );
}

// Where a notification leads, by what it is about
function linkFor(n, role) {
  const staff = role !== "employee";
  switch (n.entity_type) {
    case "leave_request": return "/leave";
    case "attendance_correction": return staff ? "/attendance?tab=corrections" : "/attendance";
    case "payslip": return "/payslips";
    case "document": return staff ? null : "/documents";
    case "payroll_run": return staff ? `/payroll/${n.entity_id}` : "/payslips";
    default: return null;
  }
}

function Notifications() {
  const { role } = useAuth().user;
  const [unread, setUnread] = useState(false);
  const [offset, setOffset] = useState(0);
  const [version, setVersion] = useState(0);
  const { data, error, reload } = useApi(`/notifications?limit=${LIMIT}&offset=${offset}&unread_only=${unread}&v=${version}`);
  const [busy, setBusy] = useState(false);

  async function mark(path) {
    setBusy(true);
    try {
      await api(path, { method: "POST" });
      setVersion((v) => v + 1);
      window.dispatchEvent(new Event("notifications-read")); // the bell in the header counts again
    } catch { /* the list stays as it was; nothing is lost */ }
    setBusy(false);
  }

  return (
    <Card title="My notifications" subtitle={data ? t("{n} unread", { n: data.unread }) : undefined}
      action={data?.unread > 0 && <button type="button" disabled={busy} onClick={() => mark("/notifications/read-all")} className="text-title-sm text-primary hover:underline">{t("Mark all read")}</button>}>
      <div role="group" aria-label={t("Show")} className="mb-space-md flex gap-1 rounded-lg bg-surface-container p-1">
        {[[false, "All"], [true, "Unread"]].map(([value, label]) => (
          <button key={label} type="button" aria-pressed={unread === value} onClick={() => { setUnread(value); setOffset(0); }}
            className={`flex-1 rounded-md px-3 py-1.5 text-title-sm ${unread === value ? "bg-surface-container-lowest text-primary shadow-sm" : "text-on-surface-variant"}`}>{t(label)}</button>
        ))}
      </div>
      {error ? <LoadError error={error} onRetry={reload} /> : !data ? <p role="status" className="text-on-surface-variant">{t("Loading…")}</p>
        : data.items.length === 0 ? <Empty icon="check_circle" title={unread ? "All caught up" : "No notifications yet"} /> : (
          <>
            <ul className="space-y-space-sm">
              {data.items.map((n) => {
                const to = linkFor(n, role);
                return (
                  <li key={n.id} className={`rounded-lg p-space-md ${n.is_read ? "bg-surface-container-low" : "bg-primary/10"}`}>
                    <div className="flex items-start justify-between gap-space-sm">
                      <p className="text-title-sm text-on-surface">{!n.is_read && <span className="me-1.5 inline-block h-2 w-2 rounded-full bg-primary align-middle" aria-label={t("Unread")} />}{tx(n.title)}</p>
                      <span className="shrink-0 text-body-sm text-on-surface-variant">{timeAgo(n.created_at)}</span>
                    </div>
                    <p className="mt-1 text-body-md text-on-surface-variant [overflow-wrap:anywhere]">{tx(n.body)}</p>
                    <div className="mt-2 flex gap-space-md text-title-sm">
                      {to && <Link to={to} onClick={() => !n.is_read && mark(`/notifications/${n.id}/read`)} className="text-primary hover:underline">{t("Open")}</Link>}
                      {!n.is_read && <button type="button" disabled={busy} onClick={() => mark(`/notifications/${n.id}/read`)} className="text-on-surface-variant hover:text-on-surface">{t("Mark read")}</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="-mx-space-lg -mb-space-lg mt-space-md"><Pager offset={offset} limit={LIMIT} total={data.total} noun="notification" onChange={setOffset} /></div>
          </>
        )}
    </Card>
  );
}
