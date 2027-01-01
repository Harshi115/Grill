# Grill

Grill is a career coach in a single chat. Type, speak, attach a file or paste a link. There are no separate sections: say what you want, or ask "What can you do?".

- **Resume:** score it against a job with evidence, find missing keywords, tailor it, build one from scratch, see it as a recruiter would, strengthen weak bullets, review a LinkedIn profile. Edit it by hand. Save as PDF or Word in three designs.
- **Jobs:** read a job from a link, compare up to five, check a posting for scam signs, write cover letters, emails and messages, compare offers, track applications with follow-up reminders you can add to a calendar.
- **Interviews:** HR, technical, behavioral, manager and coding rounds at three levels, a hands-free live voice mode, feedback on pace and filler words, a final report, salary negotiation role play, a bank of your own stories, prep sheets, quizzes, and honest answers to tough questions.
- **Growth:** learning plans, project ideas, career paths, progress over time, and groups for teachers and coaches.
- **Telegram:** the same coach as an optional bot.

Visitors can start without signing up. An optional account (email and password) makes the workspace available on other devices. The interface has a white and a black theme.

## Stack

- Next.js 15 App Router, React 19, TypeScript
- PostgreSQL 14+ via `pg` and parameterized, plain SQL
- Gemini GenerateContent REST API, JSON responses validated with Zod
- Vercel Node.js functions
- PGlite and Node's test runner for local tests only (the application itself always uses `pg`)

## Local setup

Prerequisites: Node.js 22+, npm, a PostgreSQL 14+ database, and a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

1. Extract the repository and open the `grill` directory.
2. Run:

   ```sh
   npm ci
   cp .env.example .env.local
   ```

   On Windows PowerShell, use `Copy-Item .env.example .env.local`.

3. Set the values in `.env.local`:

   | Variable | Purpose |
   | --- | --- |
   | `DATABASE_URL` | PostgreSQL connection string, with the provider's required TLS connection options. |
   | `GEMINI_API_KEY` | Server-side Gemini API key. |
   | `GEMINI_MODEL` | Optional model override. Default: `gemini-3.5-flash-lite`. Use a model available to your API key that supports JSON output. |
   | `GRILL_PASSWORD` | One ASCII password shared by everyone allowed to use the site (username `grill`). |
   | `GRILL_PUBLIC` | Set to `true` to run in production without a password, open to anyone. Production needs this or `GRILL_PASSWORD`. |
   | `GRILL_USER_DAILY_LIMIT` | AI requests per visitor per day. Default 150. One message uses 1 to 4. |
   | `GRILL_PRO_DAILY_LIMIT` | The same for accounts on the pro plan. Default 1000. |
   | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Only for the optional Telegram bot. |
   | `GRILL_SITE_DAILY_LIMIT` | AI requests for the whole site per day. Default 10000. Protects your Gemini bill. |

   For a local unsecured PostgreSQL instance use its appropriate local connection string without `sslmode=require`. For hosted PostgreSQL, prefer the provider's pooled, TLS-enabled URL and follow its certificate requirements. Do not disable certificate verification merely to make a connection succeed.

   No PostgreSQL installed? Run the bundled one in a second terminal and use `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5439/postgres`:

   ```sh
   npx pglite-server -d ./.pglite-data -p 5439 -m 4
   ```

4. Create the tables, indexes and view. Run this again after updating Grill:

   ```sh
   npm run db:init
   ```

   This runs `schema.sql` inside a transaction. You can also execute that file in your database provider's SQL editor. The initial schema is safely repeatable; use explicit migrations for later schema changes.
5. Start the app:

   ```sh
   npm run dev
   ```

6. Open http://localhost:3000. If `GRILL_PASSWORD` is configured, the browser will ask for username `grill` and your password. Authentication may be disabled solely for local development by leaving the password empty.

## Deploy to Vercel

1. Create a PostgreSQL database (for example, a hosted Postgres database with connection pooling). Initialize it with `schema.sql` before opening the site.
2. Commit this project to a private Git repository. Do not commit `.env.local` or any real API keys.
3. Import the repository into Vercel and choose Next.js. Set the root directory to the folder containing `package.json` (the extracted `grill` folder if it is nested). Use Node 22 or newer.
4. In Vercel project environment variables, configure `DATABASE_URL`, `GEMINI_API_KEY`, either `GRILL_PASSWORD` or `GRILL_PUBLIC=true`, and optionally `GEMINI_MODEL` for the environments you intend to use. Choose a unique password for production. Use different databases for previews and production if previews should not see real CVs.
5. Deploy. Vercel detects the build script and runs the Next.js production build. Use the HTTPS URL and authenticate as `grill`. Model routes request a 120-second maximum duration; ensure your Vercel plan/configuration and Gemini quota support that duration. If a shorter platform execution limit applies, a request may time out before its permitted retry finishes.
6. Test the complete flow using a non-sensitive sample job and CV. Inspect generated requirements and quotes, practice a question, ask for a cover letter and send a voice message.

No deployment or Gemini account is provisioned by this source code. You need your own credentials.

## How the chat works

`/` is the only page. For each message, `lib/agent.ts` first asks the model what the person wants (`lib/prompts/route.ts`), saves any resume or job they shared, and then runs one skill: score, tailor, edit, build, interview, write or answer. Suggested replies skip the first step. Results are stored as cards under the message.

- A new resume or job replaces the current one. Earlier jobs are kept, and "go back to the Northwind job" switches to one.
- Facts added in the chat ("I also used Docker at Demo Ltd") are saved with the resume, so later rewrites can use them.
- **New chat** clears the messages but keeps the resume. **Delete my data** removes everything.
- Voice messages are converted to WAV in the browser and transcribed by Gemini. Recordings are not stored. The microphone needs HTTPS, except on localhost. Reading aloud uses the browser's own voices.

Google's free Gemini tier allows about 15 requests a minute for the whole site, which is enough for testing or one or two people at a time. Enable billing on the key before sharing the site.

- **Live** speaks each question, listens until you pause, sends the answer and goes on. Coding answers are read by the model, not run.
- Interviews live in the `interviews` table. The final report is arithmetic over the scored answers.
- Follow-up reminders appear in the chat when it is opened. Nothing is emailed.
- Job links are fetched by the server, which refuses private network addresses (`lib/job-link.ts`). Sites that block automated reading, such as LinkedIn and Indeed, need copy and paste.
- A group's owner sees each member's name, latest resume score, interview average and last active day, never resumes or chats. Members join with a code and can leave at any time.

### Plans

Accounts are free or pro, and the plan only changes the daily limit. No payment provider is included. Change a plan with `npm run plan -- person@example.com pro`.

### Telegram

Create a bot with @BotFather, set `TELEGRAM_BOT_TOKEN` and a long random `TELEGRAM_WEBHOOK_SECRET` on the deployed site and in `.env.local`, then run `npm run telegram:setup -- https://your-site`. Each Telegram chat has its own workspace, separate from the website.

## API

Every request needs the `grill_ws` workspace cookie, which the page sets. With a password configured, also send HTTP Basic authentication as user `grill`. Errors return `{"error":"message"}`.

| Method | Route | Request | Response |
| --- | --- | --- | --- |
| POST | `/api/chat` | `{"message":"...","file":{"name":"cv.pdf","text":"..."},"voice":false}` | New messages with their cards, and the current resume and job. |
| POST | `/api/chat/new` | `{}` | Clears the conversation, keeps the resume. |
| POST | `/api/auth` | `{"action":"signup" or "signin","email":"...","password":"..."}` or `{"action":"signout"}` | Sets a new cookie. Guest work moves into the account. |
| POST | `/api/docx` | `{"content":"...","style":"classic","kind":"resume"}` | A Word file. |
| POST | `/api/resume` | `{"content":"..."}` | Saves a resume edited by hand as the main one. |
| GET | `/api/workspace/export` | – | Everything saved in the workspace, as a JSON file. |
| POST | `/api/telegram` | Telegram updates, checked with the webhook secret | `ok` |
| POST | `/api/files` | Form field `file` (PDF, DOCX or TXT, up to 4 MB) | `{"text":"..."}`. The file is not stored. |
| POST | `/api/transcribe` | Form field `file` (WAV, up to 4 MB) | `{"text":"...","speech":{...}}`. The recording is not stored. |
| POST | `/api/workspace/delete` | `{"confirm":"DELETE"}` | Deletes everything in the workspace. |

## Match score

The score is arithmetic in `lib/ats.ts`, not a number the model picks:

- **Keywords, 50%.** The model lists the job's keywords once per job, and any that are not in the posting are dropped. Code then searches the resume for each one. An exact match counts fully, a synonym counts 75%.
- **Requirements, 35%.** The model marks each requirement matched, partial or missing and cites resume lines. A match with no valid line counts as missing.
- **Structure, 15%.** Seven code checks: email, phone, three section headings, measurable results and length.

Required items weigh twice as much as preferred ones. Requirement matching is a model judgement, so that part can vary slightly between runs. Applicant tracking systems do not share a common score, so treat this as a guide.

Resume rewrites are checked line by line in `lib/resume.ts`. A line that adds a number, job keyword or capitalized name that is not in the source goes back to the original wording. These checks cannot catch every overstatement, so people should still read the result.

## Model and evidence safeguards

Each instruction is in its own file under `lib/prompts/`: requirement extraction, question generation, answer scoring, application drafting, and retry instructions.

Model requests are server-only. The API key is sent as an HTTP header, not embedded in code or browser-facing variables. The API requests JSON, parses it, and validates the result against a task-specific Zod schema; syntactically invalid JSON, a schema mismatch, missing question coverage or invalid evidence triggers one retry. A second invalid result returns a 502 without persisting that generated result. Transport and API status failures are reported, not retried automatically.

Requirement quotes must exist in the supplied job posting (ignoring whitespace differences). Drafts consist of claim, framing and gap segments. Each factual claim must cite one or more numbered CV lines and quote exact text from them. The server verifies line numbers and quoted text. Unsupported details must appear as `[needs your input: ...]`. Voice samples are never a permitted source of facts. Evidence checks establish that citations exist; they cannot mechanically prove semantic entailment of arbitrary prose. Read every generated claim and evidence pair before submitting. Models can misclassify screening criteria or score answers imperfectly; interview scores are study guidance, not hiring outcomes.

## Data and privacy

CVs, jobs, messages, interview answers and drafts are personal information stored in your Postgres database. Job descriptions, requirements and prior skill tags are sent to Gemini for the screening task; questions and candidate responses are sent for scoring; CV text is sent for matching, rewriting, drafting and chat, along with the job description. Voice recordings are sent for transcription and not stored. Review your Gemini provider's data-handling terms before pasting sensitive material, and omit unnecessary identifiers.

Workspaces are separated by a random, HTTP-only cookie. For guests, clearing it loses access; people with an account can sign in again. Passwords are stored as scrypt hashes, session tokens as SHA-256 hashes, and an account locks for 15 minutes after eight wrong passwords. There is no password reset or email verification, because that needs an email service. Visitors can delete everything from the chat. There are no analytics. Daily AI limits are counted per workspace, so someone who clears cookies gets a new personal allowance; the site-wide limit still applies. Before promoting the site widely, add password reset, rate limiting by IP address and a privacy policy, use HTTPS, and restrict database network access.

## Checks

```sh
npm run typecheck
npm test
npm run eval   # scores the five cases in evals/cases.ts with the real AI model
npm run build
```

Tests check JSON parsing and one-time retry, exact CV evidence, requirement source quotes, question coverage, valid scores, schema initialization, unique constraints, and gap view semantics against a PostgreSQL-backed local test engine. The API flow test connects through the actual pg client to a local PGlite TCP server and mocks only Gemini, exercising the whole conversation, including voice. They do not need a real Gemini key or remote database. The production build is dynamic, so it does not query a database at build time. To test your actual managed database and Gemini credentials, use the local or deployed app workflow described above.

## Project structure

- `app/` — all pages, route handlers, layout, error/loading states and responsive styles
- `components/` — the chat, result cards and voice recorder
- `lib/` — Postgres pool, queries, types, validation, grounding and Gemini client
- `lib/prompts/` — every model prompt
- `scripts/init-db.mjs` — database initialization
- `tests/` — automated checks
- `schema.sql` — database schema and skill_gaps view
- `.env.example` — environment configuration sample
- `middleware.ts` — workspace cookie and optional site password
- `package-lock.json` — exact resolved dependencies
