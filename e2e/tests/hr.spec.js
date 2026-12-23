import { chooseInMenu, expect, expectMenu, expectNoSidewaysScroll, expectPage, menu, readSession, test } from "../lib/fixtures.js";

// Menu label, address and the heading of the page
const PAGES = [
  ["Dashboard", "/", "HR overview"],
  ["Announcements", "/announcements", "Announcements"],
  ["Employee Directory", "/employees", "Employee directory"],
  ["Attendance Board", "/attendance", "Attendance board"],
  ["Leave Approvals", "/leave", "Leave approvals"],
  ["People Insights", "/insights", "People insights"],
  ["Organization Setup", "/organization", "Organization setup"],
  ["Payroll Drafts", "/payroll", "Payroll"],
  ["Payslips", "/payslips", "Payslips"],
];

// The sign-in itself happens once, in global-setup.js. This test checks what the page showed then.
test("signing in shows the HR overview", () => {
  const session = readSession("hr");
  test.skip(Boolean(session.skip), session.skip);
  expect(session.error, "Sign-in").toBeUndefined();
  expect(session.heading).toBe("HR overview");
  expect(session.problems, "Errors in the console or network").toEqual([]);
});

test.describe("HR", () => {
  test.use({ role: "hr" });

  test("the menu has the HR pages and no Admin pages", async ({ page }) => {
    await page.goto("/");
    await expectMenu(page, PAGES.map(([label]) => label));
    for (const label of ["Company Settings", "User Access", "Audit Log"]) {
      await expect(menu(page).getByRole("link", { name: label, exact: true })).toHaveCount(0);
    }
  });

  for (const [label, path, heading] of PAGES) {
    test(`${label} opens from the menu${path === "/" ? " @phone" : ""}`, async ({ page, watch }) => {
      const [start, startHeading] = path === "/" ? ["/announcements", "Announcements"] : ["/", "HR overview"];
      await page.goto(start);
      await expectPage(page, watch, startHeading);

      await chooseInMenu(page, label);
      await expect(page).toHaveURL(path);
      await expectPage(page, watch, heading);
      await expectNoSidewaysScroll(page);
    });
  }

  test("the employee search says No matches, and clearing it restores the list", async ({ page, watch }) => {
    await page.goto("/employees");
    await expectPage(page, watch, "Employee directory");
    const rows = page.getByRole("row");
    const before = await rows.allTextContents();
    test.skip(before.length === 0, "There are no employees to search yet");

    const search = page.getByRole("searchbox", { name: "Search name, code or email", exact: true });
    const nothing = page.getByText("No matches", { exact: true });
    await search.fill("zzqx nobody has this name");
    await expect(nothing).toBeVisible();
    await expect(rows).toHaveCount(0);

    await search.fill("");
    await expect(nothing).toBeHidden();
    await expect(rows).toHaveText(before);
  });

  test("Register employee opens the form, and Cancel returns without saving", async ({ page, watch }) => {
    await page.goto("/employees");
    await expectPage(page, watch, "Employee directory");
    const before = await page.getByRole("row").allTextContents();

    await page.getByRole("button", { name: "Register employee", exact: true }).click();
    await expect(page).toHaveURL("/employees/new");
    await expectPage(page, watch, "Register employee");
    const missing = page.getByText(/^Add .+ first$/);
    const cancel = page.getByRole("link", { name: "Cancel", exact: true });
    await expect(cancel.or(missing)).toBeVisible();
    test.skip(await missing.isVisible(), "The form needs a department and a designation first");

    await page.getByLabel("Full name", { exact: true }).fill("E2E test, never saved");
    await expectNoSidewaysScroll(page);
    await cancel.click();

    // Saving would be a POST, which the safety net in fixtures.js stops and reports
    await expect(page).toHaveURL("/employees");
    await expectPage(page, watch, "Employee directory");
    await expect(page.getByRole("row")).toHaveText(before);
    await expect(page.getByText("E2E test, never saved")).toHaveCount(0);
  });

  for (const path of ["/settings", "/users", "/audit"]) {
    test(`opening ${path} directly returns HR to the dashboard`, async ({ page, watch }) => {
      await page.goto(path);
      await expect(page).toHaveURL("/");
      await expectPage(page, watch, "HR overview");
    });
  }

  test("the AI assistant answers one question", async ({ page, watch }) => {
    test.skip(process.env.RUN_AI !== "1", "Set RUN_AI=1 to ask the AI assistant one question. It has a limit");
    watch.allowOnePost("/ai/chat");
    await page.goto("/");
    await expectPage(page, watch, "HR overview");

    await page.getByRole("button", { name: "Open the AI assistant", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "AI assistant", exact: true });
    await panel.getByLabel("Your question", { exact: true }).fill("How many employees are in each department?");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    await expect(panel.getByText("AI-generated", { exact: true })).toBeVisible({ timeout: 40_000 });
    await expect(panel.getByRole("alert")).toHaveCount(0);
  });
});
