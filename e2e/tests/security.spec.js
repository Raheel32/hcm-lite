import { chooseInMenu, expect, expectLogin, expectPage, menu, test } from "../lib/fixtures.js";
import { API_URL, BASE_URL, TOKEN_KEY } from "../lib/settings.js";

const EVIL = "https://evil.example";

for (const path of ["/", "/login", "/employees"]) {
  test(`the web page ${path} sends its security headers`, async ({ request }) => {
    const answer = await request.get(path);
    expect(answer.status()).toBe(200);
    const headers = answer.headers();
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["strict-transport-security"]).toMatch(/max-age=[1-9]\d*/);
  });
}

for (const path of ["/auth/me", "/employees", "/users", "/payroll/runs", "/payroll/payslips/me", "/settings", "/audit"]) {
  test(`the API answers 401 for ${path} without a token`, async ({ request }) => {
    expect((await request.get(`${API_URL}${path}`)).status()).toBe(401);
  });
}

for (const path of ["/docs", "/redoc", "/openapi.json"]) {
  test(`the API hides ${path}`, async ({ request }) => {
    expect((await request.get(`${API_URL}${path}`)).status()).toBe(404);
  });
}

test("the API does not allow another website to call it", async ({ request }) => {
  // What a browser asks before it sends a login token to another address
  const ask = (origin) => request.fetch(`${API_URL}/employees`, {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" },
  });
  const read = (origin) => request.get(`${API_URL}/health`, { headers: { Origin: origin } });
  const allowed = (answer) => answer.headers()["access-control-allow-origin"];

  expect(allowed(await ask(EVIL))).toBeUndefined();
  expect(allowed(await read(EVIL))).toBeUndefined();
  // The web app itself is allowed, which shows that the check above looks at the right thing
  const own = new URL(BASE_URL).origin;
  expect(allowed(await ask(own))).toBe(own);
  expect(allowed(await read(own))).toBe(own);
});

for (const [role, label, heading] of [["hr", "Employee Directory", "Employee directory"], ["employee", "My Payslips", "My payslips"]]) {
  test.describe(`${role} sign-out`, () => {
    test.use({ role });

    test("removes the token, and Back shows no private data", async ({ page, watch }) => {
      await page.goto("/announcements");
      await expectPage(page, watch, "Announcements");
      await chooseInMenu(page, label);
      await expectPage(page, watch, heading);
      await chooseInMenu(page, "Announcements");
      await expectPage(page, watch, "Announcements");

      const hasToken = () => page.evaluate((key) => sessionStorage.getItem(key) !== null, TOKEN_KEY);
      expect(await hasToken()).toBe(true);
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await expectLogin(page);
      expect(await hasToken()).toBe(false);

      // Twice: first to the private page, then to the page before it
      for (let i = 0; i < 2; i += 1) {
        await page.goBack();
        await expectLogin(page);
        await expect(page.getByRole("heading", { name: heading, exact: true })).toHaveCount(0);
        await expect(menu(page)).toHaveCount(0);
      }
      expect(await hasToken()).toBe(false);
    });
  });
}
