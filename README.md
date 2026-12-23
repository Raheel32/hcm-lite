# HCM Lite

AI-assisted Human Capital Management for Admin, HR and Employees. Built for the Saylani Hackathon.
The system starts **empty**: Admin sets up the company, HR registers employees, and every number
comes from what people do in the app.

## Stack

| Part | Technology |
|---|---|
| API | Python, FastAPI, SQLAlchemy |
| Database | PostgreSQL (Neon in development) |
| Auth | JWT login, bcrypt password hashing, three roles checked on the server |
| Payslips | ReportLab (PDF) |
| AI assistant | Any OpenAI-compatible chat API with tool calling (Groq, Gemini, OpenRouter, ...) |
| Frontend | React, Vite, Tailwind, React Router (every screen and the AI chat panel are built) |

## What is done

**Done (backend, every module has automated tests):**
login and roles, organization setup (settings, departments, designations, leave types, holidays),
employees with automatic logins, CSV import and export, attendance with corrections, leave with approval, payroll with
tax tables, late penalty, bonuses, deductions, loans and payslip PDFs (Admin finalizes and locks), audit log, notifications, announcements,
Admin / HR / Employee dashboards, absence warnings and attrition risk, an optional photo at check-in, employee documents,
email notifications, and the AI assistant (chat with tools, smart leave,
dashboard summary, policy questions).

**Security hardening is done in the app:** protected first-run setup, sign-in rate limiting, a strong password policy, strict production settings, sessions that end after a password change or reset, two-step login for the Admin, security headers, a CORS allow-list, hidden API docs in production, and employee names kept from the AI provider by default. Before real employee data goes online, work through [Before you go online](#before-you-go-online).

## Run it locally

You need Python 3.12 or newer and a PostgreSQL database (a free Neon project works).

```
cd backend
python -m venv venv
venv\Scripts\activate            # Windows. On macOS/Linux: source venv/bin/activate
pip install -r requirements-dev.txt
```

Create your settings file and fill it in:

```
copy .env.example .env           # macOS/Linux: cp .env.example .env
```

Put your database address in `DATABASE_URL` and a random key in `SECRET_KEY`
(the command to make one is written inside `.env.example`). Then start the API:

```
uvicorn app.main:app --reload
```

Open http://127.0.0.1:8000/docs for the interactive API page. The tables are created
automatically on the first start.

### Run the web app

You need Node.js 20 or newer. Keep the API running, then in a second terminal:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. In development the web app forwards `/api/...` calls to the API on port 8000,
so no CORS setup is needed. If the API runs elsewhere, set `API_PROXY_TARGET` (for example
`http://127.0.0.1:8001`) before `npm run dev`. A fresh database opens the first-run setup screen. For a deployed build, set
`VITE_API_URL` (see `frontend/.env.example`) to the API address.

## Create the first Admin

1. If `SETUP_TOKEN` is set in your `.env` (it is required in production), you need it for this step.
   The web app asks for it on the first-run screen. Without the web app, open `POST /setup` in `/docs` (not available in
   production), fill in the `x-setup-token` field, and send the company name and the Admin account:
   ```json
   {"company_name": "My Company", "admin_email": "admin@example.com", "admin_password": "a long passphrase of your own"}
   ```
   The password must be 12 to 128 characters. Long passphrases are welcome, spaces are fine, and there are no
   "must contain a symbol" rules. Common passwords (like `Welcome2026!!`), keyboard runs, and passwords that contain
   your email name or the company name are refused.
   Setup works **once**. After that it answers 409 for everyone, and `GET /setup/status` says `initialized: true`.
2. Log in with `POST /auth/login` and click **Authorize** with the token.
3. Admin creates HR logins (`POST /users`). HR registers employees (`POST /employees`).
   Each new login gets a temporary password that is shown once and must be changed at first sign-in.

Changing a password ends every other session of that person, and the change-password response returns a fresh token
so the person stays signed in. Admin password resets and deactivating a login end sessions too.

## Two-step login for the Admin

The Admin can turn it on with the shield button at the top of the web app: scan the QR code with an authenticator app
(Google Authenticator, Microsoft Authenticator, Authy), enter one code, and save the 10 recovery codes. In production it is
**required** by default, and the Admin cannot open anything else until it is set up. To switch that off, for example for a
demo with test data, set `ADMIN_MFA_REQUIRED=false`.

Lost the phone: sign in with a recovery code, turn two-step login off, and turn it on with the new phone.
Lost the recovery codes too: run this on the server, in the `backend` folder:

```
python -m app.reset_mfa admin@example.com
```

Changing `SECRET_KEY` also makes the authenticator codes stop working. Recovery codes and the command above still work.

## Forgotten Admin password

HR and employees ask the Admin for a new password (User Access). If the Admin forgets theirs, run this in the `backend` folder:

```
python -m app.reset_admin_password admin@example.com
```

It prints a temporary password once. Two-step login stays on, and everyone signed in with the old password is signed out.

## Pay rules, bonuses and loans

- **Late penalty** (Admin, Company Settings): off by default. When it is on, every 3 late arrivals in a month cost half a day of
  pay. Both numbers can be changed. A late half day is not counted again.
- **Income tax** (Admin, Company Settings): the app starts with the tax table from the project brief, which is **not** the current
  official one. Add a table with its first month, and each payroll month uses the newest table that has started. Check the rates
  with the FBR or an accountant before paying real people.
- **Bonuses and one-time deductions** (HR, Payroll Drafts): they count in one payroll month. A bonus is taxed in that month.
- **Loans** (HR, Payroll Drafts): payroll takes one installment a month. The balance goes down only when the Admin finalizes.
- Deductions and loans never take more than the pay, so an installment can use up the whole salary. Choose it with care.
- When a rule, bonus, deduction or loan changes after a draft was calculated, the draft is marked as out of date and cannot be
  finalized until HR recalculates it. Finalized payslips never change.

## Phone app and Urdu

- **Phone app:** open the web app on a phone and choose **Install app** in the menu or on the sign-in page. Android and desktop
  Chrome or Edge install it directly; on an iPhone the button shows the steps for Safari. It needs the internet: without a
  connection it shows a short message. Only the app's own files are kept on the phone, never salaries or attendance, and closing
  the app signs the person out.
- **Urdu:** the button on the sign-in page and in the employee's header switches between English and Urdu, right to left. It
  covers signing in and every employee screen. HR and the Admin work in English. Names, leave types, announcements and the
  payslip PDF stay as they were written.
- The texts are in `frontend/src/i18n/ur.js`, by their English text. After changing an employee screen, run `npm run check:urdu`
  in `frontend` to find texts without a translation. Have a fluent speaker read the Urdu before real use.

## Photo at check-in

Off by default (Admin, Company Settings). When it is on, the employee takes a selfie to check in, and HR and the Admin can open it
on the Attendance Board. Tell your employees first.

- Nothing recognises or compares faces. HR looks at the picture.
- A photo can be skipped, so a broken camera stops nobody. HR sees "No photo".
- Photos are small JPEGs without place or device information, kept in the database and deleted after 30 days.

## Employee documents

HR adds PDF, JPG or PNG files of up to 2 MB on an employee's profile, at most 20 per person. HR, the Admin and that employee can open
them, and each time HR or the Admin opens one it is in the audit log. The files are in the database, because a free server
keeps no files. 100 files of 2 MB fill about 200 MB, so watch the storage of your database plan.

## Emails

Optional. People get an email about leave decisions, attendance corrections, payslips and new documents, and HR about new requests.
An email only says that something is new and links to the app: no amounts, reasons or passwords. Everyone can switch theirs
off under Announcements. Made-up addresses such as `@example.com` never get one.

They are sent through [Brevo](https://www.brevo.com), because Render's free plan blocks normal email ports. Its free plan allows
300 emails a day.

1. Create a Brevo account. Add the address you want to send from as a sender, and confirm it.
2. Create an API key (Settings, SMTP & API, API keys).
3. In Settings, Security, Authorized IPs, switch off the blocking of unknown addresses for **API keys**. Render's address can
   change, and Brevo would otherwise refuse it after a while.
4. On Render, open the API service, Environment, and add `EMAIL_API_KEY` (the key) and `EMAIL_FROM` (the confirmed address).
5. Sign in as Admin, open Company Settings, and choose **Send me a test email**.

Emails sent from a free address such as Gmail can land in the spam folder. An own domain, verified in Brevo, prevents that.

## People insights

HR and the Admin see absence warnings (days in a row, the same weekday, next to weekends, often late) and an attrition risk
score from 0 to 100. The page explains every point.

- They are plain rules in `insights_service.py`, not machine learning and not AI. Nothing is sent to the AI service.
- Approved leave (sick leave included) and gender are never used.
- Days count from a person's first check-in, and a score needs 20 finished working days.
- Use them as a reason to talk to someone, never alone to decide about pay, a contract or a dismissal.

## Import and export CSV files

- **Import employees** (HR): Employee Directory, Import CSV. Download the template, fill in one row per person, and check the
  file. Every problem is listed by row, and nobody is saved until all rows are right. Up to 200 people per file. Departments and
  designations must exist first. Each person gets a login, and the temporary passwords are shown once.
- **Export** (Admin and HR): employees, one month of attendance, and one payroll run. Each download is in the audit log, because
  the files hold salaries and personal details.
- Dates are written as `2026-12-23`. A date like `05/12/2026` is refused, because it can mean May or December.
- Text that looks like a spreadsheet formula gets a leading `'`, so opening a file can never run it. Import removes it again.

## Set the AI key

The AI features are optional. Without a key the AI endpoints answer with a friendly
"not available" message and everything else works.

In `backend/.env` set:

```
AI_API_KEY=your key
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=a model that supports tool calling
```

Check your provider's current model list for a model with tool calling. The key lives only in the
backend environment: the browser never calls the AI provider. Limits: 15 seconds per request,
about 20 requests per user per hour, every call is logged in `ai_logs`, and answers carry an
"AI-generated" label. The AI can only read data through the same services and permission checks
as the normal screens, and it never saves anything.

Employee names are **not** sent to the provider unless the Admin allows it in Company Settings. The provider sees labels such
as `PERSON_1`, and the server puts the names back into the answer. Employee codes, departments and numbers are sent, and so is
a first name or nickname that someone types.

## Settings reference

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `APP_ENV` | no | `development` | `production` switches on strict startup checks |
| `DATABASE_URL` | yes | | PostgreSQL address (production needs `sslmode=require`) |
| `SECRET_KEY` | yes | | Signs login tokens. Production needs a random value of 32+ characters |
| `SETUP_TOKEN` | production | empty | Needed in the `X-Setup-Token` header to create the first Admin (16+ characters) |
| `LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP` | no | `5` | Failed sign-ins per account from one address |
| `LOGIN_MAX_FAILED_PER_IP` | no | `20` | Failed sign-ins from one address, any account |
| `LOGIN_MAX_FAILED_PER_ACCOUNT` | no | `20` | Failed sign-ins for one account, any address |
| `LOGIN_LOCKOUT_MINUTES` | no | `15` | Length of the counting window and the wait |
| `TRUSTED_PROXY_COUNT` | no | `0` | Reverse proxies in front of the app. The API log gives a hint after the first sign-in |
| `ADMIN_MFA_REQUIRED` | no | only in production | Must the Admin set up two-step login? |
| `CORS_ORIGINS` | if the web app has another address | empty | Exact addresses that may call the API, separated by commas |
| `ENABLE_API_DOCS` | no | off in production | Shows `/docs`, `/redoc` and `/openapi.json` |
| `TIMEZONE` | no | `Asia/Karachi` | Office time zone |
| `EMAIL_API_KEY` | no | empty | Brevo API key. Emails are on when this and `EMAIL_FROM` are set |
| `EMAIL_FROM` | no | empty | The confirmed sender address in Brevo |
| `EMAIL_FROM_NAME` | no | `HCM Lite` | The name people see as the sender |
| `APP_URL` | no | first of `CORS_ORIGINS` | The web app's address, for the link in emails |
| `AI_API_KEY` | no | empty | Turns the AI on when set |
| `AI_BASE_URL` | no | Groq | OpenAI-compatible endpoint |
| `AI_MODEL` | no | empty | Model name (must support tool calling) |
| `AI_TIMEOUT_SECONDS` | no | `15` | Total time allowed per AI request |
| `AI_RATE_LIMIT_PER_HOUR` | no | `20` | AI requests per user per hour |

## Security notes

- **Passwords** are hashed with bcrypt (after a SHA-256 step, so every character counts). Older hashes still work and
  are upgraded at the next sign-in.
- **Login tokens** last 60 minutes, are checked for issuer, audience, type and expiry, and carry a session number so
  a password change, reset or deactivation ends them at once. The role is always read from the database.
- **Sign-in attempts** are rate limited by account, by address, and by both together. Failed attempts are stored as
  hashes. Behind a proxy, set `TRUSTED_PROXY_COUNT` so the real address is used and fake headers are ignored.
- **First-run setup** is protected by `SETUP_TOKEN` and can only ever succeed once, even with simultaneous requests.
- **Production mode** (`APP_ENV=production`) refuses to start with a weak or placeholder `SECRET_KEY`, a database
  address without TLS, or an unprotected, uninitialised system.
- **Two-step login** codes work once, wrong ones are rate limited, and the password alone opens nothing. The secret is worked
  out from `SECRET_KEY` and a random value, so a leaked database cannot produce codes. Recovery codes are stored as hashes.
- **Answers** carry `Cache-Control: no-store`, so salaries and payslips do not stay in a cache, plus headers against framing,
  content sniffing and leaking addresses. Production adds HSTS.
- **Other websites** cannot call the API unless their exact address is in `CORS_ORIGINS`. Wildcards are refused.
- Secrets are never committed: `.env` is ignored and only `.env.example` is in the repository.

## Put it online

The API runs on Render, the web app on Vercel, and the database on Neon. All three have a free plan. `render.yaml` and
`frontend/vercel.json` hold the settings, so there is little to fill in. Do the steps in this order:

1. **Database (Neon).** Create a new, empty database for the live system, so that test data from your PC never mixes with it.
   Copy its address. It must end with `sslmode=require` (more options after it are fine).
2. **API (Render).** Choose New > Blueprint and pick this repository. Render reads `render.yaml` and asks for:
   - `DATABASE_URL`: the address from step 1
   - `CORS_ORIGINS`: the address your web app will have, such as `https://hcm-lite.vercel.app` (corrected in step 4)
   - `AI_API_KEY` and `AI_MODEL`: optional, leave them empty to keep the AI off

   Render makes `SECRET_KEY` and `SETUP_TOKEN` itself. When it is live, open `https://YOUR-API.onrender.com/health/db`.
   It should say `connected`.
3. **Web app (Vercel).** Import this repository, set **Root Directory** to `frontend`, and add the variable
   `VITE_API_URL` with the API address from step 2. The build stops with a clear message if it is missing.
   After changing it later, deploy again: the address is built into the web app.
4. **Connect them.** In Render, set `CORS_ORIGINS` to the exact address Vercel gave you (`https://`, nothing after the domain).
   Vercel's preview addresses are not on the list, so previews cannot sign in.
5. **First run.** Copy `SETUP_TOKEN` from the Environment page in Render, open the web app, create the company and the Admin,
   and set up two-step login.
6. **Proxy count.** Open the API log in Render. If it says that `TRUSTED_PROXY_COUNT` should be another number after your own
   sign-in, change it in `render.yaml` and push. Until it is right, sign-in limits count several people as one address.

Good to know:

- After 15 quiet minutes the free API goes to sleep, and the next visit takes about a minute. The web app says so while it
  waits. Open it a few minutes before a demo.
- A push to `main` goes live on Render only when the GitHub checks are green. Vercel deploys every push.
- The free Render plan has no shell. To run `app.reset_mfa` or `app.reset_admin_password` for the live system, run it on your PC
  with the live database address:

```
cd backend
$env:DATABASE_URL = "the live address"
python -m app.reset_mfa admin@example.com
Remove-Item Env:DATABASE_URL
```

### Before you go online

- Set `APP_ENV=production`, a new random `SECRET_KEY`, `SETUP_TOKEN`, and `TRUSTED_PROXY_COUNT` for your host.
  `render.yaml` does the first three.
- If the web app has its own address, set `CORS_ORIGINS` (backend) and `VITE_API_URL` (frontend).
- The web pages need their own headers (HTTPS only, no framing, a content security policy), because the API's headers do not
  cover them. On Vercel, `frontend/vercel.json` and the build do this. On another host, copy the headers from that file.
- Set up two-step login as Admin, and keep the recovery codes somewhere safe.
- Turn on database backups with your provider, and try restoring one.

## Tests

```
cd backend
python -m pytest
```

Tests use a temporary in-memory database and a scripted fake AI. They never touch your real
database or the AI provider. The same tests, plus `bandit` and `pip-audit`, run on every push
through GitHub Actions (`.github/workflows/ci.yml`).

## Project layout

```
backend/
  app/
    routes/     HTTP endpoints (thin: they call services)
    services/   business rules (attendance, leave, payroll, metrics, AI)
    models/     database tables
    schemas/    request and response shapes
    core/       security, dependencies, clock, payroll maths
  tests/        automated tests
```

Rules live in the services, so the REST API, the dashboards and the AI tools all use the same
code and always agree.
