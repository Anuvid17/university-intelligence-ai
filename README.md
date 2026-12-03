# UNIVERSITY INTELLIGENCE AI

**Tagline:** *Ask. Investigate. Understand. Decide.*  
**Challenge:** YANTRIX 2026 Agentic AI Challenge — Alliance University

Autonomous University Intelligence System that inspects a relational SQLite database dynamically, plans multi-table investigations using Google Gemini (`gemini-4-hydrogen`), validates strictly read-only SQL queries, executes them against real records, and renders grounded insights, tables, and visualizations.

---

## Project Structure

```text
university-intelligence-ai/
├── server.ts                         # Node/Express full-stack runtime (Vite + API on port 3000)
├── server/
│   ├── db.ts                         # Read-only SQLite connection, schema discovery, SQL validation
│   ├── auth.ts                       # scrypt password hashing, HMAC bearer/cookie sessions, history
│   ├── analytics.ts                  # Schema-driven dynamic dashboard & analytics queries
│   ├── agent.ts                      # 10-stage autonomous Gemini AI workflow + SSE event emitter
│   └── types.ts
├── backend/                          # Python FastAPI backend (authoritative local Windows DB target)
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py                   # FastAPI entrypoint
│   │   ├── api/routes.py             # REST & SSE endpoints
│   │   ├── agents/workflow.py        # 10-stage Google GenAI Python workflow
│   │   ├── auth/security.py          # scrypt password hashing & HMAC session tokens
│   │   ├── database/
│   │   │   ├── connection.py         # pathlib.Path + URI mode=ro SQLite connector
│   │   │   ├── schema_discovery.py   # sqlite_master + PRAGMA table_info + FK discovery
│   │   │   └── sql_validator.py      # Read-only SQL validator & bounded executor
│   │   ├── schemas/models.py         # Pydantic schemas
│   │   └── services/analytics.py     # Dynamic analytics service
│   └── tests/
│       └── test_university_ai.py     # Unit tests (DB, schema, validation, joins, empty results)
├── src/                              # React + TypeScript + Tailwind CSS + Recharts frontend
│   ├── components/
│   ├── context/
│   ├── layouts/
│   ├── pages/
│   └── types/
├── .env.example
├── package.json
└── vite.config.ts
```

---

## Environment Variables

Copy `.env.example` to `.env` and configure:

```env
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"
UNIVERSITY_DB_PATH="C:\Users\Anuvid\Downloads\university_intelligence.db"
```

---

## Local Execution

### Option A: Full-Stack Node + Vite Runtime (Port 3000)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Option B: Python FastAPI Backend + Vite Frontend (Local Windows Database)

1. Install Python dependencies:
   ```bash
   python -m venv .venv
   # Windows PowerShell:
   .venv\Scripts\Activate.ps1
   pip install -r backend/requirements.txt
   ```
2. Verify `UNIVERSITY_DB_PATH` (defaults to `C:\Users\Anuvid\Downloads\university_intelligence.db` via `pathlib.Path` in `backend/app/database/connection.py`):
   ```bash
   uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
   ```
3. Build and serve the frontend (`npm run build`) or proxy `/api` to `http://127.0.0.1:8000`.

---

## Running Tests

```bash
python3 -m unittest discover -s backend/tests -v
```

---

## Production Build & Deployment

1. Build the React frontend:
   ```bash
   npm run build
   ```
2. Set `NODE_ENV=production`, `GEMINI_API_KEY`, and `UNIVERSITY_DB_PATH` (pointing to your mounted read-only `university_intelligence.db` volume, e.g. `/app/data/university_intelligence.db`).
3. Start the production server:
   ```bash
   npm start
   ```

---

## GitHub Upload Instructions

```bash
git init
git add .
git commit -m "Initial commit: UNIVERSITY INTELLIGENCE AI (YANTRIX 2026)"
git branch -M main
git remote add origin https://github.com/<your-username>/university-intelligence-ai.git
git push -u origin main
```

Note: `.env*` (except `.env.example`) and runtime databases are excluded via `.gitignore` so secrets are never committed.
