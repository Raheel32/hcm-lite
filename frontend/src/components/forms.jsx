import { useEffect, useRef } from "react";
import { Alert, Button, Icon } from "./ui.jsx";
import { isUrdu, ltr, t, tx } from "../i18n/index.js";

// Dialogs, form fields and table pieces shared by the management screens.

// The browser's own <dialog>: it keeps keyboard focus inside and closes on Escape.
export function Modal({ title, subtitle, icon, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector("input, select, textarea, [data-cancel]")?.focus(); // the first field, or Cancel when there is none
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={tx(title)}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClose={() => { if (ref.current && !ref.current.open) onClose(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-surface-container-lowest p-0 text-on-surface shadow-modal backdrop:bg-inverse-surface/50"
    >
      <div className="flex items-start gap-space-sm p-space-lg pb-0">
        {icon && (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon name={icon} className="text-[22px]" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-title-md [overflow-wrap:anywhere]">{tx(title)}</h2>
          {subtitle && <p className="text-body-sm text-on-surface-variant">{tx(subtitle)}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label={tx("Close")} className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-low">
          <Icon name="close" className="text-[20px]" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

// The grey bar at the bottom of a dialog
export function ModalActions({ busy, label, busyLabel = "Saving…", dismiss = "Cancel", variant, onCancel, ...props }) {
  return (
    <div className="flex justify-end gap-space-sm bg-surface-container-low px-space-lg py-space-md">
      <Button type="button" variant="secondary" data-cancel disabled={busy} onClick={onCancel}>{dismiss}</Button>
      <Button variant={variant} disabled={busy} {...props}>{busy ? busyLabel : label}</Button>
    </div>
  );
}

export function ConfirmDialog({ title, children, label, dismiss, busyLabel, busy, error, onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-space-md p-space-lg">
        <div className="text-body-md text-on-surface-variant">{children}</div>
        {error && <Alert>{error}</Alert>}
      </div>
      <ModalActions type="button" variant="danger" busy={busy} label={label} dismiss={dismiss} busyLabel={busyLabel} onCancel={onClose} onClick={onConfirm} />
    </Modal>
  );
}

const CONTROL = "block w-full rounded-lg border border-on-surface/15 bg-surface-container-lowest text-body-lg text-on-surface outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/25";

export function SelectField({ label, hint, id, options, placeholder, ...props }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-title-sm text-on-surface">{tx(label)}</label>
      <div className="relative flex items-center">
        <select id={id} className={`${CONTROL} appearance-none py-2.5 ps-3.5 pe-10`} {...props}>
          {placeholder && <option value="">{tx(placeholder)}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{tx(o.label)}</option>)}
        </select>
        <Icon name="expand_more" className="pointer-events-none absolute end-3 text-[20px] text-on-surface-variant" />
      </div>
      {hint && <p className="text-body-sm text-on-surface-variant">{tx(hint)}</p>}
    </div>
  );
}

export function TextArea({ label, hint, id, ...props }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-title-sm text-on-surface">{tx(label)}</label>
      <textarea id={id} className={`${CONTROL} px-3.5 py-2.5 placeholder:text-[#9ca3af]`} {...props} />
      {hint && <p className="text-body-sm text-on-surface-variant">{tx(hint)}</p>}
    </div>
  );
}

export function CheckField({ label, hint, ...props }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-surface-container-low p-space-md">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" {...props} />
      <span>
        <span className="block text-title-sm text-on-surface">{tx(label)}</span>
        {hint && <span className="block text-body-sm text-on-surface-variant">{tx(hint)}</span>}
      </span>
    </label>
  );
}

export function SearchBox({ label, value, onChange, className = "" }) {
  return (
    <div className={`relative flex items-center ${className}`}>
      <Icon name="search" className="pointer-events-none absolute start-3 text-[20px] text-outline" />
      <input type="search" aria-label={label} placeholder={label} value={value} maxLength={100}
        onChange={(e) => onChange(e.target.value)} className={`${CONTROL} py-2 ps-10 pe-3`} />
    </div>
  );
}

export function IconButton({ icon, label, danger = false, ...props }) {
  return (
    <button type="button" aria-label={tx(label)} title={tx(label)}
      className={`rounded-lg p-2 text-on-surface-variant hover:bg-surface-container ${danger ? "hover:text-error" : "hover:text-primary"}`} {...props}>
      <Icon name={icon} className="text-[20px]" />
    </button>
  );
}

export const TH = "px-space-md py-3 text-start text-label-sm uppercase tracking-wider text-on-surface-variant";
export const TD = "px-space-md py-3 align-middle";

export function Pager({ offset, limit, total, noun, nouns = `${noun}s`, onChange }) {
  if (total === 0) return null;
  const [from, to] = [offset + 1, Math.min(offset + limit, total)];
  return (
    <div className="flex flex-wrap items-center justify-between gap-space-sm bg-surface-container-low px-space-md py-3">
      <p className="tabular text-body-md text-on-surface-variant">
        {isUrdu()
          ? t("Showing {range} of {total} {things}", { range: ltr(from === to ? from : `${from}–${to}`), total, things: t(total === 1 ? noun : nouns) })
          : <>Showing <strong className="text-on-surface">{from === to ? from : `${from}–${to}`}</strong> of <strong className="text-on-surface">{total}</strong> {total === 1 ? noun : nouns}</>}
      </p>
      {total > limit && (
        <div className="flex gap-space-sm">
          <Button variant="secondary" disabled={offset === 0} onClick={() => onChange(offset - limit)} className="disabled:opacity-50">Previous</Button>
          <Button variant="secondary" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)} className="disabled:opacity-50">Next</Button>
        </div>
      )}
    </div>
  );
}
