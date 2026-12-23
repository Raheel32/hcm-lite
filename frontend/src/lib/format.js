import { locale, ltr, t } from "../i18n/index.js";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export const formatNumber = (v) => number.format(v);
export const formatMoney = (v) => (v === null || v === undefined ? "–" : ltr(`PKR ${number.format(v)}`));
export const formatMoneyShort = (v) => compact.format(v);
export const formatPercent = (v) => (v === null || v === undefined ? "–" : ltr(`${Number(v.toFixed(1))}%`));
export const plural = (n, one, many = `${one}s`) => `${formatNumber(n)} ${t(n === 1 ? one : many)}`;

// "2026-12-21" is a calendar day, not a moment. Build it from its parts so no time zone can shift it.
export function parseDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function toDay(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export const formatDay = (day, options = { day: "numeric", month: "short" }) =>
  parseDay(day).toLocaleDateString(locale(), options);
// "3 Dec 2026" or "28 Dec to 30 Dec 2026"
export function formatRange(start, end) {
  const full = { day: "numeric", month: "short", year: "numeric" };
  if (start === end) return formatDay(start, full);
  return t("{from} to {to}", { from: formatDay(start, start.slice(0, 4) === end.slice(0, 4) ? undefined : full), to: formatDay(end, full) });
}
export const formatMonth = (period, month = "long") =>
  parseDay(`${period}-01`).toLocaleDateString(locale(), { month, year: "numeric" });

// Attendance times arrive in office time ("2026-12-21T09:04:00+05:00"): show the hour as written.
export function formatOfficeTime(iso) {
  if (!iso) return "–";
  const [h, m] = iso.slice(11, 16).split(":").map(Number);
  return ltr(`${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`);
}

export function formatDuration(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return ltr(`${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`);
}

export function timeAgo(iso) {
  // The API stores UTC; some databases drop the zone, so add it back when it is missing
  const then = new Date(/(Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : `${iso}Z`);
  const minutes = Math.floor((Date.now() - then) / 60000);
  if (minutes < 1) return t("just now");
  if (minutes < 60) return t("{n}m ago", { n: minutes });
  if (minutes < 1440) return t("{n}h ago", { n: Math.floor(minutes / 60) });
  if (minutes < 10080) return t("{n}d ago", { n: Math.floor(minutes / 1440) });
  return then.toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}
