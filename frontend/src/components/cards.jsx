import { Button, Icon } from "./ui.jsx";
import { tx } from "../i18n/index.js";

// Cards and page pieces shared by the dashboards.

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="flex flex-col gap-space-md xl:flex-row xl:items-end xl:justify-between">
      <div>
        <h1 className="text-headline-lg-mobile text-on-surface sm:text-headline-lg">{tx(title)}</h1>
        <p className="mt-1 text-body-md text-on-surface-variant">{tx(subtitle)}</p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-space-sm">{children}</div>}
    </div>
  );
}

export function Card({ title, subtitle, action, className = "", children }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-xl bg-surface-container-lowest p-space-lg shadow-card ${className}`}>
      {title && (
        <div className="mb-space-md flex items-start justify-between gap-space-sm">
          <div className="min-w-0">
            <h2 className="text-title-md text-on-surface">{tx(title)}</h2>
            {subtitle && <p className="text-body-sm text-on-surface-variant">{tx(subtitle)}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const TONES = {
  teal: "bg-primary-fixed text-on-primary-fixed-variant",
  purple: "bg-secondary-fixed text-on-secondary-fixed-variant",
  blue: "bg-surface-container-high text-primary",
  amber: "bg-tertiary-fixed text-on-tertiary-fixed-variant",
  red: "bg-error-container text-on-error-container",
};

export function KpiCard({ label, value, unit, note, icon, tone = "teal" }) {
  return (
    <section className="flex min-w-0 flex-col justify-between gap-space-md rounded-xl bg-surface-container-lowest p-space-lg shadow-card">
      <div className="flex items-start justify-between gap-space-sm">
        <h2 className="text-label-sm uppercase tracking-wider text-on-surface-variant">{tx(label)}</h2>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${TONES[tone]}`}>
          <Icon name={icon} className="text-[20px]" />
        </span>
      </div>
      <div>
        <p className="tabular text-metric-kpi text-on-surface [overflow-wrap:anywhere]">
          {unit && <span className="me-1 text-title-sm text-on-surface-variant">{unit}</span>}{value}
        </p>
        <p className="mt-1 text-body-sm text-on-surface-variant">{tx(note)}</p>
      </div>
    </section>
  );
}

export function Pill({ tone = "blue", children }) {
  return <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-label-sm ${TONES[tone]}`}>{tx(children)}</span>;
}

export function Avatar({ name }) {
  const initials = name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");
  return (
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-label-md text-primary">
      {initials}
    </span>
  );
}

export function Empty({ icon, title, children }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-space-md py-space-lg text-center">
      <span className="mb-space-sm flex h-12 w-12 items-center justify-center rounded-full bg-surface-container-low text-outline">
        <Icon name={icon} />
      </span>
      <p className="text-title-sm text-on-surface">{tx(title)}</p>
      {children && <p className="mt-1 max-w-xs text-body-sm text-on-surface-variant">{tx(children)}</p>}
    </div>
  );
}

export function LoadError({ error, onRetry }) {
  return (
    <Card>
      <Empty icon="error" title="This page could not be loaded">{error.message}</Empty>
      <Button variant="secondary" icon="refresh" className="mx-auto" onClick={onRetry}>Try again</Button>
    </Card>
  );
}

export function DashboardSkeleton() {
  const box = "animate-pulse rounded-xl bg-surface-container motion-reduce:animate-none";
  return (
    <div role="status" aria-label={tx("Loading dashboard")} className="space-y-space-lg">
      <div className="grid gap-space-lg sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => <div key={i} className={`h-36 ${box}`} />)}
      </div>
      <div className="grid gap-space-lg lg:grid-cols-2">
        {[1, 2].map((i) => <div key={i} className={`h-72 ${box}`} />)}
      </div>
    </div>
  );
}

export function Select({ label, icon, value, onChange, options }) {
  return (
    <label className="relative flex items-center">
      <span className="sr-only">{tx(label)}</span>
      <Icon name={icon} className="pointer-events-none absolute start-3 text-[18px] text-on-surface-variant" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-[15rem] appearance-none rounded-lg border border-on-surface/15 bg-surface-container-lowest py-2.5 ps-9 pe-9 text-title-sm text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
      >
        {options.map((o) => <option key={o.value} value={o.value}>{tx(o.label)}</option>)}
      </select>
      <Icon name="expand_more" className="pointer-events-none absolute end-2.5 text-[18px] text-on-surface-variant" />
    </label>
  );
}
