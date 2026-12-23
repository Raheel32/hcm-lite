import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useApi } from "../../api/useApi.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Avatar, Empty, KpiCard, LoadError, PageHeader, Select } from "../../components/cards.jsx";
import { IconButton, Pager, SearchBox, TD, TH } from "../../components/forms.jsx";
import DownloadButton from "../../components/DownloadButton.jsx";
import { Button } from "../../components/ui.jsx";
import { formatDay, formatNumber } from "../../lib/format.js";
import { DATE, StatusPill } from "./shared.jsx";

const LIMIT = 20;

export default function DirectoryPage() {
  const isHr = useAuth().user.role === "hr";
  const navigate = useNavigate();
  // The filters live in the address, so Back from a profile returns to the same list
  const [params, setParams] = useSearchParams();
  const filter = (key) => params.get(key) ?? "";
  const offset = Math.max(0, Number(filter("offset")) || 0);
  const filtered = Boolean(filter("search") || filter("department_id") || filter("designation_id") || filter("status"));

  const filters = new URLSearchParams();
  for (const key of ["search", "department_id", "designation_id", "status"]) if (filter(key)) filters.set(key, filter(key));
  const query = new URLSearchParams([...filters, ["limit", LIMIT], ["offset", offset]]);
  const { data, error, loading, reload } = useApi(`/employees?${query}`);
  const departments = useApi("/departments?include_inactive=true");
  const designations = useApi("/designations?include_inactive=true");

  function change(key, value) {
    const next = new URLSearchParams(params);
    if (key !== "offset") next.delete("offset"); // a new filter starts at the first page
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  // Search a moment after typing stops, not on every key
  const [text, setText] = useState(filter("search"));
  useEffect(() => {
    if (text.trim() === filter("search")) return undefined;
    const timer = setTimeout(() => change("search", text.trim()), 300);
    return () => clearTimeout(timer);
  });

  const names = (list) => (list.data ?? []).map((d) => ({ value: String(d.id), label: d.name }));

  return (
    <div className="space-y-space-lg">
      <PageHeader title="Employee directory" subtitle="Everyone in the company, past and present.">
        {data?.total > 0 && <DownloadButton path={`/employees/export?${filters}`} filename="employees.csv" label={filtered ? "Export this list" : "Export CSV"} />}
        {isHr && <Button variant="secondary" icon="group" onClick={() => navigate("/employees/import")}>Import CSV</Button>}
        {isHr && <Button icon="person_add" onClick={() => navigate("/employees/new")}>Register employee</Button>}
      </PageHeader>

      <Counts />

      <section className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-card" aria-busy={loading}>
        <div className="flex flex-wrap items-center gap-space-sm p-space-md">
          <SearchBox label="Search name, code or email" value={text} onChange={setText} className="w-full sm:w-72" />
          <Select label="Department" icon="domain" value={filter("department_id")} onChange={(v) => change("department_id", v)}
            options={[{ value: "", label: "All departments" }, ...names(departments)]} />
          <Select label="Designation" icon="badge" value={filter("designation_id")} onChange={(v) => change("designation_id", v)}
            options={[{ value: "", label: "All designations" }, ...names(designations)]} />
          <Select label="Status" icon="group" value={filter("status")} onChange={(v) => change("status", v)}
            options={[{ value: "", label: "Any status" }, { value: "active", label: "Active" }, { value: "probation", label: "Probation" }, { value: "exited", label: "Exited" }]} />
          {filtered && <Button variant="ghost" onClick={() => { setText(""); setParams({}, { replace: true }); }}>Clear all</Button>}
        </div>

        {error ? <LoadError error={error} onRetry={reload} />
          : !data ? <p role="status" className="p-space-lg text-center text-on-surface-variant">Loading…</p>
          : data.items.length === 0 ? (
            <div className="flex flex-col items-center pb-space-lg">
              {offset > 0 ? <Empty icon="group" title="This page is empty" /> : filtered ? <Empty icon="search" title="No matches">Try another name or clear a filter.</Empty> : (
                <Empty icon="group" title="No employees yet">{isHr ? "Register the first employee to get started." : "HR registers employees, and they appear here."}</Empty>
              )}
              {offset > 0 && <Button variant="secondary" onClick={() => change("offset", "")}>Go to the first page</Button>}
            </div>
          ) : (
            <>
              <EmployeeTable items={data.items} isHr={isHr} />
              <Pager offset={offset} limit={LIMIT} total={data.total} noun="employee"
                onChange={(v) => { change("offset", v > 0 ? String(v) : ""); window.scrollTo(0, 0); }} />
            </>
          )}
      </section>
    </div>
  );
}

function Counts() {
  const active = useApi("/employees?status=active&limit=1").data?.total;
  const probation = useApi("/employees?status=probation&limit=1").data?.total;
  const exited = useApi("/employees?status=exited&limit=1").data?.total;
  const show = (n) => (n === undefined ? "–" : formatNumber(n));
  const current = active === undefined || probation === undefined ? undefined : active + probation;
  return (
    <div className="grid grid-cols-2 gap-space-md xl:grid-cols-4 xl:gap-space-lg">
      <KpiCard label="Current employees" icon="groups" value={show(current)} note="Active and on probation" />
      <KpiCard label="Active" icon="badge" tone="blue" value={show(active)} note="Confirmed staff" />
      <KpiCard label="On probation" icon="pending_actions" tone="amber" value={show(probation)} note="Not confirmed yet" />
      <KpiCard label="Exited" icon="person_off" tone="purple" value={show(exited)} note="Records are kept" />
    </div>
  );
}

function EmployeeTable({ items, isHr }) {
  const navigate = useNavigate();
  return (
    <table className="w-full table-fixed text-body-md lg:table-auto">
      <thead className="bg-surface-container-low">
        <tr>
          <th className={TH}>Employee</th>
          <th className={`${TH} hidden md:table-cell`}>Department</th>
          <th className={`${TH} hidden lg:table-cell`}>Designation</th>
          <th className={`${TH} w-28`}>Status</th>
          <th className={`${TH} hidden xl:table-cell`}>Joined</th>
          {isHr && <th className={`${TH} hidden w-16 sm:table-cell`}><span className="sr-only">Actions</span></th>}
        </tr>
      </thead>
      <tbody>
        {items.map((e) => (
          <tr key={e.id} className="border-t border-surface-container hover:bg-surface-container-low/60">
            <td className={TD}>
              <Link to={`/employees/${e.id}`} className="group flex items-center gap-space-sm">
                <span className="hidden sm:block"><Avatar name={e.full_name} /></span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="text-title-sm text-on-surface [overflow-wrap:anywhere] group-hover:text-primary group-hover:underline">{e.full_name}</span>
                    <span className="tabular text-label-sm text-on-surface-variant">{e.employee_code}</span>
                  </span>
                  <span className="block truncate text-body-sm text-on-surface-variant">{e.email}</span>
                  <span className="block truncate text-body-sm text-on-surface-variant md:hidden">{e.designation.name}, {e.department.name}</span>
                </span>
              </Link>
            </td>
            <td className={`${TD} hidden md:table-cell`}>{e.department.name}</td>
            <td className={`${TD} hidden lg:table-cell`}>{e.designation.name}</td>
            <td className={TD}><StatusPill status={e.status} /></td>
            <td className={`${TD} tabular hidden whitespace-nowrap xl:table-cell`}>{formatDay(e.join_date, DATE)}</td>
            {isHr && (
              <td className={`${TD} hidden py-1.5 text-right sm:table-cell`}>
                {e.status !== "exited" && <IconButton icon="edit" label={`Edit ${e.full_name}`} onClick={() => navigate(`/employees/${e.id}/edit`)} />}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
