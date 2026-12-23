import { test as base, expect } from "@playwright/test";
import { BASE_URL, PHONE, TOKEN_KEY } from "./settings.js";
import { Watch } from "./watch.js";

export { expect };

// What global-setup.js found out for "hr" or "employee": { token, heading, problems }, { skip } or { error }
export const readSession = (role) => JSON.parse(process.env[`E2E_SESSION_${role.toUpperCase()}`] ?? "{}");

export const test = base.extend({
  // Set with test.use({ role: "hr" }). Without it a test runs signed out.
  role: [null, { option: true }],

  // The login of the role. Without one the test is skipped, before a browser starts.
  session: async ({ role, trace }, use) => {
    if (!role) return use(null);
    const session = readSession(role);
    test.skip(Boolean(session.skip), session.skip);
    test.skip(Boolean(session.error), `The ${role} sign-in failed, see the first test of ${role}.spec.js`);
    if ((trace?.mode ?? trace) !== "off") throw new Error("Tracing would write the login token to disk. Run the signed-in tests without --trace and --ui.");
    return use(session);
  },

  // Every test that opens a page is watched, and fails when the page had an error the test did not allow
  page: async ({ session, page }, use) => {
    const watch = new Watch(page);
    page.watch = watch;
    if (session) {
      await readOnly(page, watch);
      await keepSignedIn(page, session.token);
    }
    await use(page);
    await watch.settled();
    expect(watch.problems, "Errors in the console or network").toEqual([]);
  },
  watch: async ({ page }, use) => use(page.watch),
});

// Puts the token in place once per tab. After signing out it must not come back.
function keepSignedIn(page, token) {
  return page.addInitScript(([origin, key, value]) => {
    if (location.origin !== origin || sessionStorage.getItem("e2e_started")) return;
    sessionStorage.setItem("e2e_started", "1");
    sessionStorage.setItem(key, value);
  }, [new URL(BASE_URL).origin, TOKEN_KEY, token]);
}

// The safety net for a live system: while signed in, only reading gets through. Anything else is stopped in the
// browser and fails the test. The AI test opens the one door it needs with watch.allowOnePost.
async function readOnly(page, watch) {
  const posts = [];
  watch.allowOnePost = (path) => posts.push(path);
  await page.context().route("**/*", (route) => {
    const request = route.request();
    if (["GET", "HEAD", "OPTIONS"].includes(request.method())) return route.continue();
    const open = posts.indexOf(new URL(request.url()).pathname);
    if (request.method() === "POST" && open >= 0) {
      posts.splice(open, 1);
      return route.continue();
    }
    watch.found.push(`STOPPED, this would change live data: ${request.method()} ${request.url()}`);
    return route.abort("blockedbyclient");
  });
}

// ---------- steps used by several files ----------

// The page shows its own heading, everything has loaded, and there is no error message
export async function expectPage(page, watch, heading) {
  await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
  await watch.settled();
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("status", { name: "Loading dashboard", exact: true })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("This page could not be loaded", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Could not load requests", { exact: true })).toHaveCount(0);
}

export async function expectNoSidewaysScroll(page) {
  await page.setViewportSize(PHONE);
  await expect.poll(() => page.evaluate(async () => {
    await document.fonts.ready;
    return document.documentElement.scrollWidth - document.documentElement.clientWidth;
  }), { message: "Pixels the page can scroll sideways at 375px" }).toBeLessThanOrEqual(0);
}

export async function expectLogin(page) {
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("heading", { name: "Sign in to HCM Lite", exact: true })).toBeVisible();
}

export const menu = (page) => page.getByRole("navigation", { name: "Main", exact: true });

// On a phone the menu is behind a button
export async function chooseInMenu(page, label) {
  const burger = page.getByRole("button", { name: "Open menu", exact: true });
  if (await burger.isVisible()) await burger.click();
  await menu(page).getByRole("link", { name: label, exact: true }).click();
}

export async function expectMenu(page, labels) {
  const links = menu(page).getByRole("link");
  await expect(links).toHaveCount(labels.length);
  for (const [i, label] of labels.entries()) await expect(links.nth(i)).toHaveAccessibleName(label);
}
