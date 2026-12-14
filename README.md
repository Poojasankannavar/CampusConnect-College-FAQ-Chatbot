# CampusConnect — College FAQ Chatbot

CampusConnect is a responsive full-stack college FAQ assistant built with React, Vite, Node.js, and Express. It combines multilingual keyword and phrase similarity with confidence scores, account authentication, role-based administration, chat history, feedback, analytics, and unanswered-question review. The matching method is explainable NLP-style text similarity; this is **not** a trained AI or LLM chatbot. All application records use local JSON files. No database, paid API, or external AI service is required.

> **Sample data:** The FAQ answers are illustrative. Verify and replace them with college-approved information before real student use. Hindi translations are also sample text and should be reviewed by a fluent speaker.

## Features

- Student registration and sign-in, with hashed passwords, expiring signed sessions, logout revocation, and password change.
- Admin-only FAQ create/read/update/delete, user role management, analytics, and unanswered-question resolution.
- English and Hindi FAQ text, Hindi/English keyword matching, automatic Devanagari detection, and a language selector.
- Confidence score for matches, a clear fallback below the matching threshold, and logging for unanswered questions.
- Per-account chat history grouped into complete conversations, searchable history, plain-text export, helpfulness feedback, responsive chat, loading states, suggested prompts, and clear-chat controls.
- Live API health indicator with a retry action and a local Vite proxy to avoid localhost/127.0.0.1 connection mismatches.
- Input validation, API error responses, CORS allowlisting, auth rate limiting, and security response headers.

## Stack and local storage

React 18, Vite 5, JavaScript, Node.js 18+, Express 4, CORS, dotenv, browser Fetch API, and JSON files. Records are stored in `backend/data/` (`users.json`, `faqs.json`, `conversations.json`, `feedback.json`, `unanswered.json`, and `revoked-sessions.json`). Passwords are stored as salted scrypt hashes. JWT signing uses `JWT_SECRET`; local development generates a temporary secret if none is set, which invalidates sessions after a restart. Production requires a configured secret.

JSON file storage is intentionally simple for an academic/demo app. It is not safe for concurrent multi-instance hosting, and Render's local disk may be ephemeral. Use a durable database or mounted persistent disk before operating this as a real student service.

## Run in VS Code

Install Node.js 18 or newer. Open the project root folder in VS Code. In one terminal from the root, install dependencies once (skip if already installed), then start both services together:

```powershell
npm install --prefix backend
npm install --prefix frontend
npm run dev
```

Leave that terminal running and open `http://127.0.0.1:5173/`. The frontend proxies `/api` requests to the backend at `http://127.0.0.1:5000`, so local access works from either `localhost` or `127.0.0.1` without a browser CORS mismatch. The API health endpoint is `http://127.0.0.1:5000/api/health`; the app header shows API status and lets you retry the health check. Do not open `index.html` with Live Server; this is a Vite/React application. If either port is already occupied, stop the old service or check whether it is already serving the app.

Set backend `.env` values:

```dotenv
PORT=5000
CLIENT_URL=http://localhost:5173,http://127.0.0.1:5173,http://localhost:5500,http://127.0.0.1:5500
JWT_SECRET=<random secret with at least 32 characters>
ADMIN_EMAIL=<administrator email>
ADMIN_PASSWORD=<12+ characters with uppercase, lowercase, number and symbol>
```

The admin account is created at backend startup if its email is not already present. This workspace's local admin email and password are stored in the ignored `backend/.env`; read them there to sign in and keep them private. A fresh checkout should set its own values first. Registration creates student accounts only; an administrator can grant admin role in the dashboard. Runtime JSON records are also ignored by Git to keep student data out of source control. Leave `VITE_API_URL` empty for local development to use the Vite proxy. For Vercel set `VITE_API_URL` to the backend origin. Restart/rebuild Vite after changing `VITE_API_URL`.

## API reference

All request and response bodies use JSON. Authenticated routes use `Authorization: Bearer <token>`.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | API health |
| POST | `/api/auth/register` | Public | Create a student account |
| POST | `/api/auth/login` | Public | Sign in |
| GET | `/api/auth/me` | Signed in | Return current account |
| POST | `/api/auth/logout` | Signed in | Revoke current session |
| POST | `/api/auth/password` | Signed in | Change password and expire sessions |
| GET | `/api/faqs` | Public | Read active suggested questions |
| POST | `/api/chat` | Guest or signed in | NLP-style FAQ matching and confidence |
| POST | `/api/feedback` | Public | Record helpful/not-helpful feedback |
| GET / DELETE | `/api/history` | Signed in | List or clear the current user's history |
| GET | `/api/admin/analytics` | Admin | Usage counts and 7-day activity |
| GET / POST | `/api/admin/faqs` | Admin | List or create FAQs |
| PUT / DELETE | `/api/admin/faqs/:id` | Admin | Update or delete an FAQ |
| GET | `/api/admin/unanswered` | Admin | Review unmatched questions |
| PATCH | `/api/admin/unanswered/:id` | Admin | Mark open/resolved |
| GET | `/api/admin/users` | Admin | List account profiles without password hashes |
| PATCH | `/api/admin/users/:id/role` | Admin | Change student/admin role |

Registration rejects roles supplied by the client. Passwords must be 12–128 characters and contain uppercase, lowercase, numeric, and symbol characters. Questions are limited to 500 characters; FAQ category, question, answer, and keyword inputs are validated. The auth routes are rate-limited by client IP. Public chat works without an account; only authenticated student chats are saved to that student's history.

## Tests

Run the integration suite from the project root:

```powershell
npm test
```

The suite uses temporary JSON files and an ephemeral local HTTP server. It covers registration/password validation, login, role enforcement, multilingual matching/confidence, unknown questions, student history isolation, feedback, analytics, FAQ CRUD, unanswered resolution, and final-admin protection. Build the frontend with:

```powershell
npm run build
```

## Deployment outline

### Render API

Create a Render Web Service from the GitHub repository. Set root directory `backend`, build command `npm install`, start command `npm start`; configure `JWT_SECRET` with a unique random value, `CLIENT_URL` with the exact Vercel origin, and `ADMIN_EMAIL`/`ADMIN_PASSWORD` with private credentials. Verify `/api/health` after deploy.

### Vercel frontend

Import the same repository with root directory `frontend`, framework Vite, build command `npm run build`, and output folder `dist`. Set `VITE_API_URL` to the Render service origin, with no `/api` suffix. Redeploy after setting build-time environment variables. Update Render's `CLIENT_URL` to the deployed Vercel origin.

Before production use, provide persistent storage for JSON records or migrate to a supported persistent data store, configure TLS, rotate secrets, and review sample FAQ content. Free host plans, features, and availability can change.

## GitHub

Create a new empty GitHub repository, then from the project root run:

```powershell
git init
git add .
git commit -m "Upgrade CampusConnect FAQ chatbot"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/college-faq-chatbot.git
git push -u origin main
```

Do not commit `.env`, `node_modules`, or `frontend/dist`. Add screenshots to `screenshots/` and link them here when available.
