# CareBridge HMS

CareBridge is a fictional, local academic prototype for a hospital management workflow. It demonstrates patient registration, Health IDs, consent-aware record sharing, document upload and review, encounter workflows, audit history, and AI-assisted record summaries.

> **Prototype only:** use fictional data. This software is not intended for clinical care, production use, or storage of real patient information. The seeded accounts, demo verification code, database, and local uploads are not production security controls.

## Requirements

- Python 3.11 or newer
- Node.js 20 or newer (npm included)
- Optional: Tesseract OCR installed locally for OCR of supported image uploads
- Optional: an OpenAI or Gemini API key for the server-side AI adapter. The app works without a key using its deterministic demo provider.

## Run locally on Windows

Open two PowerShell terminals in the project directory.

### Backend

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

The API is at `http://127.0.0.1:8000`; interactive API documentation is at `http://127.0.0.1:8000/docs`. On first startup, the app creates the database tables, local upload directory, and fictional demo records.

#### Use Supabase PostgreSQL

1. In Supabase, open **Connect** and choose **Session pooler** (port `5432`) for a persistent backend such as this FastAPI app.
2. Copy the PostgreSQL connection string.
3. In `backend/.env`, set `DATABASE_URL` to that string. Keep the password URL-encoded if it contains special characters such as `@`, `#`, `/`, or `%`.
4. Ensure the URL contains SSL mode, for example:

```env
DATABASE_URL=postgresql://postgres.PROJECT_REF:DATABASE_PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres?sslmode=require
```

The `postgresql://` form is supported by SQLAlchemy with the installed `psycopg2-binary` driver. If the dashboard gives a different pooler host or includes `?pgbouncer=true`, keep the dashboard-provided host/query and add `&sslmode=require` if SSL mode is absent.

After changing `.env`, restart Uvicorn. On startup, the app creates its tables in Supabase and seeds fictional demo records only when the corresponding records do not already exist. Existing SQLite data is not migrated automatically; use a database migration/export process if you need to copy it into Supabase.

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` requests to the local backend at port 8000.

## Demo accounts

All accounts are fictional and are seeded automatically into an empty database. The login page also provides demo account selection.

| Role | Email | Password |
| --- | --- | --- |
| Patient (Aarav Mehta) | `aarav.patient@carebridge.demo` | `DemoPatient#123` |
| Patient (Priya Nair) | `priya.patient@carebridge.demo` | `DemoPatient#123` |
| Junior doctor, Hospital A | `junior.a@carebridge.demo` | `DemoStaff#123` |
| Senior doctor, Hospital A | `senior.a@carebridge.demo` | `DemoStaff#123` |
| Hospital A administrator | `admin.a@carebridge.demo` | `DemoAdmin#123` |
| Junior doctor, Hospital B | `junior.b@carebridge.demo` | `DemoStaff#123` |
| Senior doctor, Hospital B | `senior.b@carebridge.demo` | `DemoStaff#123` |
| Hospital B administrator | `admin.b@carebridge.demo` | `DemoAdmin#123` |

Patient registration uses the fictional demo OTP `123456`. The seeded Aarav profile has consent for Hospital A only; Priya has consent for both simulated hospitals. These records let you explore consent and emergency access flows.

## Configuration

Backend settings are read from environment variables or `backend/.env`. See `backend/.env.example` for the available names. Keep API keys and secrets out of source control. To use Gemini for this fictional-data demonstration, set `AI_PROVIDER=gemini` and put your key in `GEMINI_API_KEY` in `backend/.env`, then restart the backend. The key stays on the backend and must never be placed in the React frontend. Patient health answers require Gemini and will return a service error rather than a demo answer if Gemini is unavailable. Gemini requests use `GEMINI_MODEL` first and try `GEMINI_FALLBACK_MODEL` if the primary model returns HTTP 404, 429, or 503. `GET /api/ai/status` reports which mode is active; other provider failures may use the labeled offline demo response.

The patient assistant can answer general health-education questions and explain the extracted text of a selected uploaded document in plain language. Scanned or image-only files may need OCR/manual text entry before the assistant can explain their contents.

Live AI requests send a limited set of authorized record excerpts to the configured external model provider. Use fictional data only in this student prototype. A provider key does not make this application approved for real patient information or clinical use.

The default SQLite database and uploaded files live under `backend/`. Keep them fictional and local. To reset a demo environment, stop the backend, remove `backend/carebridge.db`, and restart it; the seed data will be recreated. This removes locally saved demo changes. Uploaded files under `backend/storage/uploads` are separate and must be removed separately if you want a clean upload directory.

## Main workflows

- Register a fictional patient and sign in to review profile, documents, encounters, consent grants, reminders, and the patient assistant's general health explanations and record-grounded answers.
- Sign in as a junior doctor to find a patient by Health ID or QR token, check access, start an encounter, upload documents, and submit a case for senior review.
- Sign in as a senior doctor to review queued encounters, request more information, inspect source records, and sign a treatment plan with optional prescriptions.
- Sign in as an administrator to review audit events, user availability, grants, and access activity.

## API overview

- `GET /api/health` — local service health and prototype notice
- `GET /api/auth/demo-accounts` — fictional demo credentials and OTP
- `POST /api/auth/login`, `POST /api/auth/register-patient`, `GET /api/auth/me` — authentication and patient registration
- `GET /api/patients` and patient-specific routes — lookup and patient record access
- `/api/documents` — upload, classify, confirm, and retrieve authorized documents
- `/api/encounters` — junior and senior encounter workflows
- `/api/ai` — record-grounded assistant tasks
- `/api/admin` — administrative audit and access views

See `/docs` for the full route schemas.

## Manual smoke-check guide

1. Start both servers and confirm the landing page loads and `GET /api/health` returns `status: ok`.
2. Sign in to the seeded patient account and open the patient dashboard. Registering a new fictional patient should issue a Health ID.
3. Sign in as the Hospital A junior doctor, open a seeded patient, and review the consent/access state before starting or continuing an encounter.
4. Sign in as the Hospital A senior doctor and review a pending encounter; try requesting more information, then exercise the plan approval flow with fictional data.
5. Sign in as an administrator and confirm the resulting actions appear in the audit view.
6. Try a patient lookup from Hospital B with Aarav (consent gate) and Priya (active cross-hospital consent) to explore both access paths.

This guide is for a local demonstration only. AI output is draft support and must not be treated as medical advice.

The patient assistant can ask for a city or postal code when you ask about a nearby pharmacy. This prototype does not yet have a live maps/pharmacy directory integration, so it will not claim to return verified nearby shop listings or opening hours.
