import { useState } from "react";
import { ICONS } from "./icons.js";
import { tx } from "../i18n/index.js";

// Shared building blocks, styled from the Stitch design system (hcm_lite/DESIGN.md).

const MIRRORED = ["arrow_back", "arrow_forward", "chevron_left", "chevron_right", "login", "logout"]; // these point the other way in Urdu

export function Icon({ name, filled = false, className = "" }) {
  if (import.meta.env.DEV && !ICONS.includes(name)) console.error(`Icon "${name}" is missing from components/icons.js`);
  return (
    <span aria-hidden="true" className={`icon ${filled ? "icon-filled" : ""} ${MIRRORED.includes(name) ? "rtl:-scale-x-100" : ""} ${className}`}>
      {name}
    </span>
  );
}

export function Logo({ dark = false, subtitle }) {
  return (
    <div className="flex items-center gap-space-sm">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-on-primary shadow-md">
        <Icon name="hub" filled className="text-[22px]" />
      </div>
      <div className="flex flex-col">
        <span className={`text-headline-sm tracking-tight ${dark ? "text-surface" : "text-on-surface"}`}>
          HCM <span className={dark ? "text-primary-fixed" : "text-primary"}>Lite</span>
        </span>
        {subtitle && (
          <span className={`text-label-sm uppercase tracking-wider ${dark ? "text-outline-variant" : "text-outline"}`}>
            {tx(subtitle)}
          </span>
        )}
      </div>
    </div>
  );
}

const BUTTON_STYLES = {
  // Primary teal: the main action on a screen
  primary: "bg-primary text-on-primary hover:bg-on-primary-fixed-variant active:bg-on-primary-fixed shadow-sm disabled:bg-primary/60",
  // White with a hairline border
  secondary: "bg-surface-container-lowest text-on-surface border border-on-surface/15 hover:bg-surface-container-low",
  // Soft tinted, used for "Log out"
  soft: "bg-surface-container text-on-surface hover:bg-surface-container-high",
  // Purple, only for AI actions
  ai: "bg-ai text-white hover:bg-on-secondary-fixed-variant shadow-sm",
  danger: "bg-error text-on-error hover:bg-on-error-container shadow-sm disabled:bg-error/60",
  ghost: "text-on-surface-variant hover:bg-surface-container-low",
};

export function Button({ children, variant = "primary", size = "md", icon, iconRight, className = "", ...props }) {
  const sizes = { md: "px-4 py-2.5 text-title-sm", lg: "px-5 py-3.5 text-title-md" };
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg transition-colors disabled:cursor-not-allowed ${sizes[size]} ${BUTTON_STYLES[variant]} ${className}`}
      {...props}
    >
      {icon && <Icon name={icon} className="text-[20px]" />}
      {tx(children)}
      {iconRight && <Icon name={iconRight} className="text-[20px]" />}
    </button>
  );
}

// Text input with optional leading icon. Password fields get a show/hide toggle.
export function Field({ label, hint, id, icon, type = "text", aside, ...props }) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="block text-title-sm text-on-surface">{tx(label)}</label>
        {aside}
      </div>
      <div className="relative flex items-center">
        {icon && <Icon name={icon} className="pointer-events-none absolute start-3 text-[20px] text-outline" />}
        <input
          id={id}
          type={isPassword && visible ? "text" : type}
          className={`block w-full rounded-lg border border-on-surface/15 bg-surface-container-lowest py-2.5 text-body-lg text-on-surface placeholder:text-[#9ca3af] outline-none transition [unicode-bidi:plaintext] focus:border-primary focus:ring-2 focus:ring-primary/25 ${icon ? "ps-10" : "ps-3.5"} ${isPassword ? "pe-11" : "pe-3.5"}`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="absolute end-2 rounded-md p-1.5 text-outline hover:text-on-surface"
            aria-label={tx(visible ? "Hide password" : "Show password")}
          >
            <Icon name={visible ? "visibility_off" : "visibility"} className="text-[20px]" />
          </button>
        )}
      </div>
      {hint && <p className="text-body-sm text-on-surface-variant">{tx(hint)}</p>}
    </div>
  );
}

const ALERT_STYLES = {
  error: ["bg-error-container text-on-error-container", "error"],
  success: ["bg-present-tint text-[#047857]", "check_circle"],
  info: ["bg-surface-container-low text-on-surface", "info"],
  warning: ["bg-late-tint text-tertiary", "lock_clock"],
};

export function Alert({ children, tone = "error", title, onClose }) {
  if (!children && !title) return null;
  const [style, icon] = ALERT_STYLES[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-lg px-4 py-3 text-body-md ${style}`}>
      <Icon name={icon} className={`mt-0.5 text-[20px] ${tone === "info" ? "text-ai" : ""}`} />
      <div className="min-w-0 flex-1 whitespace-pre-line">
        {title && <p className="text-title-sm">{tx(title)}</p>}
        {tx(children)}
      </div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label={tx("Dismiss")} className="self-start opacity-70 hover:opacity-100">
          <Icon name="close" className="text-[18px]" />
        </button>
      )}
    </div>
  );
}

// A single requirement line in a password checklist
export function Check({ ok, children }) {
  return (
    <li className={`flex items-center gap-2 text-body-sm ${ok ? "text-primary" : "text-on-surface-variant"}`}>
      <Icon name={ok ? "check_circle" : "radio_button_unchecked"} className="text-[18px]" />
      {tx(children)}
    </li>
  );
}

export function FullPageMessage({ children }) {
  return <div className="flex min-h-screen items-center justify-center px-4 text-center text-body-md text-on-surface-variant">{children}</div>;
}
