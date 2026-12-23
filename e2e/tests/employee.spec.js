import { chooseInMenu, expect, expectMenu, expectNoSidewaysScroll, expectPage, readSession, test } from "../lib/fixtures.js";
import { API_URL } from "../lib/settings.js";

const GREETING = /^Good (morning|afternoon|evening), \S+$/;

// Menu label, address and the heading of the page
const PAGES = [
  ["My Dashboard", "/", GREETING],
  ["Announcements", "/announcements", "Announcements"],
  ["My Attendance", "/attendance", "My attendance"],
  ["My Leave", "/leave", "My leave"],
  ["My Payslips", "/payslips", "My payslips"],
  ["My Documents", "/documents", "My documents"],
];

// Node's own fetch: Playwright's request object writes the headers, and so the token, into its error messages
const get = (path, token) => fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${token}` } });

// The sign-in itself happens once, in global-setup.js. This test checks what the page showed then.
test("signing in greets the employee by name", async () => {
  const session = readSession("employee");
  test.skip(Boolean(session.skip), session.skip);
  expect(session.error, "Sign-in").toBeUndefined();

  const answer = await get("/dashboard/me", session.token);
  expect(answer.status).toBe(200);
  const { employee } = await answer.json();
  expect(session.heading).toMatch(GREETING);
  expect(session.heading.split(", ")[1]).toBe(employee.full_name.split(" ")[0]);
  expect(session.problems, "Errors in the console or network").toEqual([]);
});

test.describe("Employee", () => {
  test.use({ role: "employee" });

  test("the menu has only the employee's own pages", async ({ page }) => {
    await page.goto("/");
    await expectMenu(page, PAGES.map(([label]) => label));
  });

  for (const [label, path, heading] of PAGES) {
    test(`${label} opens from the menu${path === "/" ? " @phone" : ""}`, async ({ page, watch }) => {
      const [start, startHeading] = path === "/" ? ["/announcements", "Announcements"] : ["/", GREETING];
      await page.goto(start);
      await expectPage(page, watch, startHeading);

      await chooseInMenu(page, label);
      await expect(page).toHaveURL(path);
      await expectPage(page, watch, heading);
      await expectNoSidewaysScroll(page);
    });
  }

  for (const path of ["/employees", "/payroll", "/settings"]) {
    test(`opening ${path} directly returns the employee to the dashboard`, async ({ page, watch }) => {
      await page.goto(path);
      await expect(page).toHaveURL("/");
      await expectPage(page, watch, GREETING);
    });
  }

  for (const path of ["/employees", "/users"]) {
    test(`the API refuses GET ${path} with the employee's token`, async ({ session }) => {
      expect((await get(path, session.token)).status).toBe(403);
    });
  }
});
