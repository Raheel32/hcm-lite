import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { parseEnv } from "node:util";
import { chromium } from "@playwright/test";
import { API_URL, BASE_URL, TOKEN_KEY } from "./lib/settings.js";
import { Watch } from "./lib/watch.js";

const LOGINS = fileURLToPath(new URL("./.env.e2e", import.meta.url));
const WAKE_UP_MS = 120_000;

// Runs once before all tests. It signs in here and not in a test, because Playwright starts a fresh process after every
// failed test: the login would be repeated each time, and five wrong passwords lock an account.
// The tokens are handed over in memory (process.env) and are never written to a file. The passwords stay in this function.
export default async function globalSetup() {
  await wakeUp();
  const logins = existsSync(LOGINS) ? parseEnv(readFileSync(LOGINS, "utf8")) : {};
  for (const role of ["hr", "employee"]) {
    const name = role.toUpperCase();
    const session = await signIn(role, logins[`${name}_EMAIL`], logins[`${name}_PASSWORD`]);
    process.env[`E2E_SESSION_${name}`] = JSON.stringify(session);
    console.log(`${role}: ${session.skip ?? session.error ?? "signed in"}`);
  }
}

async function wakeUp() {
  console.log(`Waking up ${API_URL} (up to 2 minutes after a quiet time)`);
  const giveUpAt = Date.now() + WAKE_UP_MS;
  let last;
  while (Date.now() < giveUpAt) {
    try {
      const res = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(giveUpAt - Date.now()) });
      if (res.ok) return;
      last = `it answered ${res.status}`;
    } catch (error) {
      last = error.message;
    }
    await pause(2000);
  }
  throw new Error(`The API did not wake up within ${WAKE_UP_MS / 1000} seconds: ${last}`);
}

async function signIn(role, email, password) {
  const name = role.toUpperCase();
  if (!email || !password) return { skip: `${name}_EMAIL or ${name}_PASSWORD is missing in e2e/.env.e2e, so the ${role} tests are skipped` };

  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage({ baseURL: BASE_URL, viewport: { width: 1280, height: 800 } });
    const watch = new Watch(page);
    await page.goto("/login");
    await page.getByLabel("Work email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    const [answer] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/auth/login")),
      page.getByRole("button", { name: "Sign in", exact: true }).click(),
    ]);

    if (!answer.ok()) return { error: `The app refused the ${role} login (${answer.status()}). Check e2e/.env.e2e before the next run: five wrong passwords lock the login` };
    const login = await answer.json();
    if (login.role !== role) return { error: `${name}_EMAIL belongs to the role "${login.role}", not "${role}"` };
    if (login.must_change_password) return { error: `The ${role} login still has its temporary password. Sign in by hand once, choose a new password and put it in e2e/.env.e2e` };

    const heading = page.getByRole("heading", { level: 1 });
    await heading.waitFor({ timeout: 60_000 });
    await watch.settled();
    return {
      token: await page.evaluate((key) => sessionStorage.getItem(key), TOKEN_KEY),
      heading: await heading.innerText(),
      problems: watch.problems,
    };
  } catch (error) {
    // Only the first line: Playwright's details can contain the text that was typed
    return { error: `The ${role} sign-in did not finish: ${error.message.split("\n")[0].replaceAll(password, "***")}` };
  } finally {
    await browser.close();
  }
}
