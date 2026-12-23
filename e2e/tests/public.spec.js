import { expect, expectLogin, expectNoSidewaysScroll, test } from "../lib/fixtures.js";

// Nobody is signed in here, so a trace holds no secrets and helps to explain a failure
test.use({ trace: "retain-on-failure" });

test("the home page sends a signed-out visitor to the login @phone", async ({ page }) => {
  await page.goto("/");
  await expectLogin(page);
  await expectNoSidewaysScroll(page);
});

test("reloading the login page works @phone", async ({ page }) => {
  await page.goto("/login");
  await expectLogin(page);
  const answer = await page.reload();
  expect(answer.status()).toBe(200);
  await expectLogin(page);
});

test("Show password reveals the typed password @phone", async ({ page }) => {
  await page.goto("/login");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("not a real password");
  await expect(password).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "Show password", exact: true }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("not a real password");

  await page.getByRole("button", { name: "Hide password", exact: true }).click();
  await expect(password).toHaveAttribute("type", "password");
});

// The only wrong password of a run, so this test must not get the @phone tag. A new invented address each time,
// because five failures lock an address for 15 minutes.
test("a wrong login shows an error and stays on the login page", async ({ page, watch }) => {
  watch.allow(/401.*\/auth\/login$/);
  await page.goto("/login");
  await page.getByLabel("Work email", { exact: true }).fill(`e2e-${Date.now()}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("not a real password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await expect(page.getByRole("alert")).toContainText("Invalid email or password");
  await expectLogin(page);
});

for (const path of ["/employees", "/payroll", "/settings"]) {
  test(`${path} leads a signed-out visitor to the login`, async ({ page }) => {
    await page.goto(path);
    await expectLogin(page);
  });
}
