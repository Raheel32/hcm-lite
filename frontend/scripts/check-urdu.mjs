// Finds employee-facing texts without an Urdu version: npm run check:urdu
import fs from "node:fs";
import { UR } from "../src/i18n/ur.js";

const SCREENS = [
  "App", "components/AppLayout", "components/Assistant", "components/DownloadButton", "components/InstallButton", "components/LeaveBalances",
  "components/cards", "components/forms", "components/requests", "components/ui", "components/Camera", "pages/MyDocumentsPage", "pages/AnnouncementsPage", "pages/ChangePasswordPage",
  "pages/ComingSoonPage", "pages/LoginPage", "pages/attendance/MyAttendancePage", "pages/attendance/month", "pages/dashboards/EmployeeDashboard",
  "pages/leave/MyLeavePage",
];
const TEXT = '"((?:[^"\\\\]|\\\\.)*)"';
const missing = new Map();
const need = (file, text) => { if (/[A-Za-z]{2}/.test(text) && !(text in UR)) missing.set(text, file); };

for (const file of [...SCREENS.map((name) => `${name}.jsx`), "lib/format.js", "pages/payroll/shared.jsx", "pages/payroll/ExtrasTabs.jsx", "pages/payroll/PayslipsPage.jsx", "components/Documents.jsx"]) {
  const code = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  // t("...") and t(condition ? "..." : "...")
  for (const call of code.matchAll(new RegExp(`\\bt\\((?:[^()"]*\\?\\s*)?${TEXT}(?:\\s*:\\s*${TEXT})?`, "g"))) for (const text of call.slice(1)) if (text) need(file, text);
  if (!SCREENS.includes(file.replace(".jsx", ""))) continue; // the payroll files also hold HR screens
  // texts handed to the shared components
  for (const [, , text] of code.matchAll(new RegExp(`\\b(title|subtitle|label|hint|note|placeholder|busyLabel|dismiss)=${TEXT}`, "g"))) need(file, text);
  // busy ? "Sending…" : "Send"
  for (const [, a, b] of code.matchAll(new RegExp(`\\?\\s*${TEXT}\\s*:\\s*${TEXT}`, "g"))) for (const text of [a, b]) if (/^[A-Z][a-z]/.test(text)) need(file, text);
  for (const [, text] of code.matchAll(/>\s*([A-Z][^<>{}=;]*[a-z.…?!])\s*</g)) need(file, text);
}
// Texts only HR and the Admin see, in files that both use
const STAFF = /^(Deleted automatically|Showing$|Cannot reach the API|Lite$|you@company|Post the first|Posts for the whole|Who |How many employees|How is attendance|What did|Ask about people|New announcement|Everyone in the company sees it|Title|Message|Show until|Leave empty to keep|Post|Delete|Deleting|It disappears|Show expired|Nothing is waiting|Note to the employee|Needed to reject|Approve|Approving|Reject|Rejecting|Two-step login|English$|Tax is|Posting)/;
const list = [...missing].filter(([text]) => !STAFF.test(text));
for (const [text, file] of list) console.log(`${file}: ${text}`);
console.log(list.length ? `${list.length} texts have no Urdu.` : `All texts have Urdu (${Object.keys(UR).length} entries).`);
process.exitCode = list.length ? 1 : 0;
