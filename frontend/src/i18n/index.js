import { UR, UR_PATTERNS } from "./ur.js";

// English and Urdu. The English text is the key, so the pages stay readable.
//   t("Sign in")                                a fixed text. In development a missing translation is logged.
//   t("{n} hours to go", { n: 3 })              with values
//   tx(anything)                                for shared components: translates known texts, leaves names and data alone
// Urdu covers the sign-in pages and everything an employee sees. HR and the Admin work in English (see App.jsx).

const KEY = "hcm_lang";
let language = "en";

export const setLanguage = (next) => { language = next; };
export const isUrdu = () => language === "ur";
export const locale = () => (isUrdu() ? "ur-PK" : "en-GB");

export function savedLanguage() {
  try { return localStorage.getItem(KEY) === "ur" ? "ur" : "en"; } catch { return "en"; }
}
export function saveLanguage(next) {
  try { localStorage.setItem(KEY, next); } catch { /* storage blocked: the choice lasts until the page is closed */ }
}

const fill = (text, values) => (values ? text.replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all) : text);

export function t(text, values) {
  if (!isUrdu()) return fill(text, values);
  if (import.meta.env.DEV && !(text in UR)) console.error(`No Urdu for: ${text}`);
  return fill(UR[text] ?? text, values);
}

export function tx(value) {
  if (!isUrdu() || typeof value !== "string") return value;
  if (value in UR) return UR[value];
  for (const [pattern, write] of UR_PATTERNS) {
    const match = value.match(pattern);
    if (match) return write(match);
  }
  return value;
}

// Keeps amounts, times and codes in their left-to-right order inside an Urdu sentence
export const ltr = (text) => (isUrdu() ? `\u2066${text}\u2069` : text);
