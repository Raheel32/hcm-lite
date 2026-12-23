import { useEffect, useState } from "react";
import { useApi } from "../../api/useApi.js";
import { Empty, LoadError, PageHeader, Select } from "../../components/cards.jsx";
import { Pager, SearchBox } from "../../components/forms.jsx";
import { Button, Icon } from "../../components/ui.jsx";
import { timeAgo } from "../../lib/format.js";

const LIMIT = 50;

// "leave.approve" -> "Leave approve"
const actionLabel = (a) => (a.charAt(0).toUpperCase() + a.slice(1)).replaceAll(/[._]/g, " ");

// Read-only history of every change, newest first
export default function AuditPage() {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const actions = useApi("/audit/actions");

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(text.trim()); setOffset(0); }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const query = new URLSearchParams({ limit: LIMIT, offset });
  if (search) query.set("search", search);
  if (action) query.set("action", action);
  if (from) query.set("date_from", from);
  if (to) query.set("date_to", to);
  const { data, error, loading, reload } = useApi(`/audit?${query}`);
  const filtered = Boolean(search || action || from || to);
  const date = (setter) => (e) => { setter(e.target.value); setOffset(0); };

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Audit log" subtitle="Who changed what, and when. Entries cannot be edited or deleted." />
      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
        <div className="flex flex-wrap items-end gap-space-sm p-space-md">
          <SearchBox label="Search text or email" value={text} onChange={setText} className="w-full sm:w-72" />
          <Select label="Action" icon="history" value={action} onChange={(v) => { setAction(v); setOffset(0); }}
            options={[{ value: "", label: "All actions" }, ...(actions.data ?? []).map((a) => ({ value: a, label: actionLabel(a) }))]} />
          <label className="flex items-center gap-2 text-body-md text-on-surface-variant">From
            <input type="date" value={from} max={to || undefined} onChange={date(setFrom)} className="rounded-lg border border-on-surface/15 bg-surface-container-lowest px-3 py-2 text-title-sm text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/25" />
          </label>
          <label className="flex items-center gap-2 text-body-md text-on-surface-variant">to
            <input type="date" value={to} min={from || undefined} onChange={date(setTo)} className="rounded-lg border border-on-surface/15 bg-surface-container-lowest px-3 py-2 text-title-sm text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/25" />
          </label>
          {filtered && <Button variant="ghost" onClick={() => { setText(""); setAction(""); setFrom(""); setTo(""); setOffset(0); }}>Clear all</Button>}
        </div>
        {error ? <LoadError error={error} onRetry={reload} />
          : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
          : data.items.length === 0 ? <Empty icon="history" title={filtered ? "No matches" : "Nothing recorded yet"} /> : (
            <>
              <ul>{data.items.map((e) => <Entry key={e.id} entry={e} />)}</ul>
              <Pager offset={offset} limit={LIMIT} total={data.total} noun="entry" nouns="entries" onChange={(o) => { setOffset(o); window.scrollTo(0, 0); }} />
            </>
          )}
      </section>
    </div>
  );
}

function Entry({ entry }) {
  const [open, setOpen] = useState(false);
  const hasDetails = entry.before || entry.after;
  const when = new Date(/(Z|[+-]\d\d:\d\d)$/.test(entry.created_at) ? entry.created_at : `${entry.created_at}Z`);
  return (
    <li className="border-t border-surface-container">
      <div className="flex flex-wrap items-start gap-space-md px-space-md py-3">
        <div className="w-36 shrink-0">
          <p className="tabular text-title-sm text-on-surface">{when.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
          <p className="text-body-sm text-on-surface-variant">{timeAgo(entry.created_at)}</p>
        </div>
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-body-md text-on-surface [overflow-wrap:anywhere]">{entry.summary}</p>
          <p className="text-body-sm text-on-surface-variant">
            {entry.actor?.email ?? "System"}{entry.actor?.role && ` (${entry.actor.role})`} · <span className="font-mono">{entry.action}</span>
          </p>
        </div>
        {hasDetails && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-title-sm text-primary hover:bg-surface-container-low">
            {open ? "Hide changes" : "Show changes"}<Icon name="expand_more" className={`text-[18px] transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>
      {open && <Changes before={entry.before} after={entry.after} />}
    </li>
  );
}

const show = (v) => (v === null || v === undefined ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));

function Changes({ before, after }) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return (
    <div className="overflow-x-auto px-space-md pb-space-md">
      <table className="w-full rounded-lg bg-surface-container-low text-body-sm">
        <thead>
          <tr className="text-start text-label-sm uppercase tracking-wider text-on-surface-variant">
            <th className="px-3 py-2">Field</th>{before && <th className="px-3 py-2">Before</th>}{after && <th className="px-3 py-2">After</th>}
          </tr>
        </thead>
        <tbody className="font-mono">
          {keys.map((k) => {
            const changed = before && after && show(before[k]) !== show(after[k]);
            return (
              <tr key={k} className={`border-t border-surface-container-high ${changed ? "bg-warn-tint" : ""}`}>
                <td className="px-3 py-1.5 text-on-surface-variant">{k}</td>
                {before && <td className="px-3 py-1.5 [overflow-wrap:anywhere]">{show(before[k])}</td>}
                {after && <td className={`px-3 py-1.5 [overflow-wrap:anywhere] ${changed ? "font-semibold text-on-surface" : ""}`}>{show(after[k])}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
