# End-to-end tests

These tests open the live HCM Lite web app in a real browser and check it the way a person would. They only read:
they sign in, open pages and search. They never save, approve or delete anything, and while signed in the browser
blocks every request that would.

The commands below are for PowerShell. Run them inside the `e2e` folder.

## 1. Install (once)

You need Node.js 20.12 or newer.

```
cd e2e
npm install
npx playwright install --no-shell chromium
```

## 2. Add the logins (once)

```
copy .env.e2e.example .env.e2e
```

Open `.env.e2e` and fill in one HR login and one Employee login. Use logins whose temporary password was already
changed. Do not use the Admin login: it needs two-step codes, so it is not tested.

Git ignores `.env.e2e`. Never put real values in `.env.e2e.example`, because that file is shared.

Without this file the HR and Employee tests are skipped, and everything else still runs.

## 3. Run the tests

| What | Command |
|---|---|
| All tests | `npm test` |
| One file | `npx playwright test tests/public.spec.js` |
| One test, by part of its name | `npx playwright test -g "employee search"` |
| Watch the browser while it works | `npx playwright test --headed` |

The first run after a quiet time can wait up to 2 minutes while the free API wakes up.

The AI assistant test is off, because the AI has a limit. To ask it one question:

```
$env:RUN_AI = "1"; npm test; Remove-Item Env:RUN_AI
```

## 4. Open the report

```
npm run report
```

It shows every test, and a screenshot for each one that failed. Press Ctrl+C in the terminal to close it.
Reports and screenshots can show real names and salaries, so do not share them. Git ignores them.

## If something goes wrong

- **"The app refused the hr login"**: the email or password in `.env.e2e` is wrong. Correct it before the next run.
  Five wrong passwords lock a login for 15 minutes.
- **"still has its temporary password"**: sign in by hand once, choose a new password, and put it in `.env.e2e`.
- **"Tracing would write the login token to disk"**: leave out `--trace` and `--ui`. They work only for `public.spec.js`.
- **"STOPPED, this would change live data"**: a test or a page tried to save something, and it was blocked.

## The files

- `tests/public.spec.js`: the login page and visitors who are not signed in
- `tests/hr.spec.js`: the HR pages
- `tests/employee.spec.js`: the Employee pages
- `tests/security.spec.js`: security headers, the API's refusals, and signing out
- `global-setup.js`: wakes the API and signs in once per role
- `lib/`: shared steps, and the check for console and network errors

To test another address, set `BASE_URL` and `API_URL` first.
