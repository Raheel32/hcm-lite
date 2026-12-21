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
| Frontend | React, Vite, Tailwind, React Router (in progress: setup, sign-in, password change, role layout, the three dashboards, organization setup, the employee directory, attendance, leave and payroll done) |

## What is done and what is not

**Done (backend, every module has automated tests):**
login and roles, organization setup (settings, departments, designations, leave types, holidays),
employees with automatic logins, attendance with corrections, leave with approval, payroll with
tax slab and payslip PDFs (Admin finalizes and locks), audit log, notifications, announcements,
Admin / HR / Employee dashboards, and the AI assistant (chat with tools, smart leave,
dashboard summary, policy questions).

**Not done yet:** the remaining web screens, CSV import and export, camera attendance, and the optional
bonus items (attrition risk score, absence anomaly flags, late-penalty rule, PWA).

**Security hardening is in progress.** Done: protected first-run setup, sign-in rate limiting, a stronger password policy, strict production settings, and ending sessions after a password change or reset. Still planned: security headers and cache rules for payroll responses, hiding the API docs in production, a CORS allow-list, a setting for sharing employee names with the AI provider, and Admin multi-factor login. Do not put real employee data into a public deployment until these are finished.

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
   In `/docs`, open `POST /setup`, fill in the `x-setup-token` field, and send the company name and the Admin account:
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
| `TRUSTED_PROXY_COUNT` | no | `0` | Reverse proxies you control in front of the app (Render: 1) |
| `TIMEZONE` | no | `Asia/Karachi` | Office time zone |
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
- Secrets are never committed: `.env` is ignored and only `.env.example` is in the repository.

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
