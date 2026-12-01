# Channel Analytics Comparison

[![Next.js](https://img.shields.io/badge/Next.js-16.2.4-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.2.4-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![Prisma](https://img.shields.io/badge/Prisma-7.8.0-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)

Channel Analytics Comparison is a web application for tracking, comparing, and managing YouTube channel performance inside a single dashboard. It supports comparison groups, daily and monthly analytics, user administration, and role-based access control.

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Environment Requirements](#environment-requirements)
- [Environment Variables](#environment-variables)
- [Run Locally](#run-locally)
- [Run with Docker](#run-with-docker)
- [Default Account](#default-account)
- [Useful Scripts](#useful-scripts)
- [Core Application Flows](#core-application-flows)
- [Security and Access Control](#security-and-access-control)
- [Production Notes](#production-notes)

## Overview

This project is built for teams that need to:

- Compare multiple YouTube channels inside the same workspace.
- Track top-line metrics such as total views, subscribers, video count, and publishing cadence.
- Review historical trends through daily and monthly tables and charts.
- Manage internal users through an admin interface.
- Run the stack locally or through Docker for development and demos.

## Video library setup

Video sync also retrieves VidIQ `breakout_score` in batches of up to 30 using the existing
`VIDIQ_BEARER_TOKEN` pool. Badges appear only above 2 (blue below 10, red from 10).
The lightning filter keeps scores above 2; the calendar filters publication dates in GMT+7,
including the entire end date. Both filters combine with search and the existing sort in all views.
Resync existing channels to populate scores. A null score means VidIQ has no score available;
failed requests preserve stored scores and can be retried with the sync icon (its tooltip shows the error).

Run `npx prisma migrate deploy` and `npx prisma generate`, then restart the dev server.
Metadata uses the existing `YOUTUBE_API_KEY`; no Python worker is required.

Open a comparison group → **Thư viện video**, select a channel, then **Đồng bộ toàn bộ video** for existing channels.
Admins can also open the library using the video icon in the channel management table.
Viewer access is read-only; owners/editors can sync videos.

Videos are upserted by YouTube ID in batches of up to 50, linked by channel foreign key.
Date/time displays use GMT+7.
Only public videos with a known duration greater than 180 seconds are imported and displayed (including in counts and search). This conservative filter also excludes regular videos of three minutes or less; previously saved short/unknown-duration records remain in the database but are hidden.
Only public videos returned by YouTube are importable; this downloads metadata, not MP4 files.
Previously saved videos remain when YouTube no longer returns them; counts can therefore differ from the current public channel count.

Background sync uses Next.js `after` on the persistent Node server. A database lease prevents duplicate syncs;
after a process restart or timeout, wait two minutes and retry. Saved pages survive; metadata rescans from page one.
This is not an independent durable queue: on serverless hosts, execution duration limits still apply.

Run the pagination/metadata regression checks with `node --test tests/youtube-videos.test.mjs` (Node 22.18+).

## Video topics (tab "Chủ đề")

Each video gets AI tags in three groups: **Địa điểm** (location), **Đối tượng** (who causes the trouble: Karen, customer, passenger, wife…),
and **Xung đột** (main conflict/action). The worker downloads the video's captions with `yt-dlp` (manual English/Vietnamese
first, then the spoken auto-caption track; the same approach as the deep-searching project), keeps the first 2,000 words and
asks a local Ollama model to pick tags from the fixed list in `src/lib/topics/taxonomy.ts`. Videos without captions are tagged
from title + description (marked "từ tiêu đề"). Edit the taxonomy to add tags; keys are stored, labels are display-only.

The tab ranks tags by total views, % of analysed views, video count and average views, for 1/3/6/12 months or all time,
for the whole group or one channel. Click a tag to see its per-channel split and top videos; the matrix shows what share
of each channel's views comes from each tag.

Cookies: copy valid Netscape `cookies.txt` files (e.g. from deep-searching `nextjs-app/data/`) into `data/`. The folder is git- and docker-ignored and mounted into the container by docker-compose.

Requirements: `yt-dlp` (`pip install yt-dlp`; on Windows it runs as `python -m yt_dlp`) and Ollama with the model pulled
(`ollama pull qwen3.5:9b`). Owners/editors press **Phân tích** to queue channels; the worker (`npm run worker`) processes
newest videos first, one at a time with a random 5–10 s pause before each caption download like deep-searching (about 10 s per video, ~8k videos per day) and keeps tagging newly synced videos of those channels automatically.

| Variable | Default | Purpose |
| --- | --- | --- |
| `TOPIC_OLLAMA_MODEL` | `qwen3.5:9b` | Tagging model (qwen2.5 3b/7b mislabel offenders and invent drugs) |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama server |
| `TOPIC_CONCURRENCY` | `1` | Videos processed in parallel (1–4); deep-searching also runs 1 |
| `TOPIC_CAPTION_WORDS` | `2000` | Caption words sent to the model |
| `TOPIC_CAPTION_LANGS` | `en,vi` | Caption language priority |
| `TOPIC_MIN_DELAY_SECONDS` / `TOPIC_MAX_DELAY_SECONDS` | `5` / `10` | Random pause before each caption download (YouTube rate-limits per IP) |
| `YTDLP_BIN` | `yt-dlp` (`python -m yt_dlp` on Windows) | yt-dlp command |
| `YTDLP_JS_RUNTIME` | `node` | JS runtime yt-dlp uses for YouTube (empty to disable) |
| `YTDLP_COOKIES_FILE`, `YTDLP_COOKIES_FILE_2` | `data/cookies.txt`, `data/cookies2.txt` | Netscape cookie files tried in order for each video (same as deep-searching); invalid files are skipped |
| `TOPIC_ANALYSIS_ENABLED` | `true` | Set `false` to disable the tagging loop in the worker |

If YouTube still rate-limits caption downloads (HTTP 429 / bot check), the worker pauses captions for 30 minutes, doubling up to 6 hours on repeated blocks, then resumes. Other tools fetching captions from the same IP (e.g. deep-searching) share that limit.

## Key Features

- Channel video library with server-side search, date/view sorting, pagination and descriptions.
- Adding or refreshing a channel also starts its full public uploads sync (only videos longer than 180 seconds).
- Credentials-based authentication with `NextAuth`
- Automatic redirect from `/` to `/login` or `/dashboard` depending on session state
- Create, rename, update, and delete comparison groups
- Add YouTube channels to groups from channel URLs
- Sync channel data from the YouTube Data API and VidIQ API
- Visualize daily view growth and monthly performance trends
- Navigate groups from a persistent sidebar
- Manage users from the `Admin` page:
  - list users
  - create new users
  - reset passwords
  - delete users
- Restrict `/admin` to users with the `ADMIN` role

## Screenshots

The images below are real screenshots captured from the running application, focused on the primary analytics experience.

### Dashboard overview

![Dashboard overview](./docs/images/dashboard-overview.png)

### Channel comparison table

![Channel comparison table](./docs/images/compare-table.png)

### Daily views growth chart

![Daily views growth chart](./docs/images/daily-views-chart.png)

### Monthly comparison table

![Monthly comparison table](./docs/images/monthly-comparison-table.png)

### Monthly views chart

![Monthly views chart](./docs/images/monthly-views-chart.png)

## Architecture

The application uses the Next.js App Router with Server Components, Server Actions, and Prisma as the data access layer.

```mermaid
flowchart LR
    A[Browser] --> B[Next.js App Router]
    B --> C[NextAuth]
    B --> D[Server Actions]
    D --> E[Prisma Client]
    E --> F[(PostgreSQL)]
    D --> G[YouTube Data API]
    D --> H[VidIQ API]
```

## Tech Stack

| Area | Technology |
| --- | --- |
| Frontend | Next.js 16, React 19, Tailwind CSS 4 |
| Authentication | NextAuth |
| Database | PostgreSQL |
| ORM | Prisma 7 + `@prisma/adapter-pg` |
| Charts | Recharts |
| Icons | Lucide React |
| Containers | Docker, Docker Compose |

## Project Structure

```text
.
├── prisma/
│   ├── migrations/
│   ├── schema.prisma
│   └── seed.ts
├── public/
├── src/
│   ├── app/
│   │   ├── (app)/
│   │   │   ├── admin/
│   │   │   ├── dashboard/
│   │   │   └── group/[id]/
│   │   ├── actions/
│   │   ├── api/auth/[...nextauth]/
│   │   ├── login/
│   │   └── page.tsx
│   ├── components/
│   └── lib/
├── docs/
│   └── images/
├── Dockerfile
├── docker-compose.yml
└── README.md
```

## Environment Requirements

- Node.js `20+`
- npm `10+`
- PostgreSQL `15+`
- Docker Desktop if you want to run the stack in containers
- Valid credentials for:
  - YouTube Data API v3
  - VidIQ API

## Environment Variables

Create a `.env` file in the project root:

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/channel_analytics?schema=public"

NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="your-secret-key-change-this-in-production"

YOUTUBE_API_KEY="your_youtube_api_key"
VIDIQ_BEARER_TOKEN="your_vidiq_bearer_token"
VIDIQ_CLIENT_ID="your_vidiq_client_id"
```

### Variable reference

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `NEXTAUTH_URL` | Yes | Base URL of the application |
| `NEXTAUTH_SECRET` | Yes | Secret used for JWT/session signing |
| `YOUTUBE_API_KEY` | Yes | API key for YouTube channel metadata |
| `VIDIQ_BEARER_TOKEN` | Yes | Bearer token for VidIQ |
| `VIDIQ_CLIENT_ID` | Yes | Client ID sent with VidIQ requests |

## Run Locally

### 1. Install dependencies

```bash
npm install
```

### 2. Start PostgreSQL

You can use a local PostgreSQL instance or start one with Docker:

```bash
docker compose up -d db
```

### 3. Sync the schema and seed data

```bash
npx prisma db push
npx prisma generate
npx prisma db seed
```

### 4. Start the application

```bash
npm run dev
```

By default:

- App: `http://localhost:3000`
- Database through Docker: `localhost:5433`

## Run with Docker

### Build the image

```bash
docker compose build
```

### Start the full stack

```bash
docker compose up -d
```

### Access the services

- Application: `http://localhost:3002`
- PostgreSQL: `localhost:5433`

### Stop the containers

```bash
docker compose down
```

### Remove containers and the local database volume

```bash
docker compose down -v
```

## Default Account

The seed script creates a default administrator account:

- Email: `admin@example.com`
- Password: `admin123`
- Role: `ADMIN`

Use this only for local development. Replace the credentials and `NEXTAUTH_SECRET` before deploying anywhere real.

## Useful Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Build the production bundle |
| `npm run start` | Run the production build |
| `npm run lint` | Run ESLint |

## Core Application Flows

### Authentication and authorization

1. A user signs in with email and password.
2. NextAuth validates the credentials through `CredentialsProvider`.
3. The JWT session receives a `role`.
4. Middleware and server layouts enforce route-level access rules.
5. Standard users land on the dashboard, while admins can also reach `/admin`.

### Adding a channel to a group

1. A user submits a YouTube channel URL.
2. The app resolves the `channelId`.
3. The server calls the YouTube API and VidIQ API in parallel.
4. The data is upserted into `Channel`, `DailyStat`, and `MonthlyStat`.
5. The related UI routes are revalidated to show the latest metrics.

## Security and Access Control

- `/admin` is protected at two layers:
  - middleware token checks
  - server-side layout checks
- Only users with `role = ADMIN` can access the admin area.
- Sessions use the `jwt` strategy.
- Passwords are hashed with `bcryptjs`.

## Production Notes

- Replace all default secrets in `.env`.
- Never commit real credentials to the repository.
- Replace the default seeded admin account with your own bootstrap process.
- Put the app behind TLS, typically through a reverse proxy or a cloud platform that terminates HTTPS.
- Use a dedicated production database instead of a local Docker volume.
- Set up regular PostgreSQL backups.


## Durable updates and production

Build and run the web server and separate worker:

```sh
npx prisma migrate deploy
npm run build
npm run start:production -- --port 3001
```

For an existing database previously managed with `prisma db push`, baseline its
migration history before using `migrate deploy`. Never reset an existing database.
The production launcher supervises two independent processes and restarts either
one after a crash. `npm start` also launches both processes. Alternatively run `npm run start:web -- --port 3001` and `npm run worker`
under your process manager. Docker starts the same production launcher.
Keep the host and PostgreSQL running; auto-start after an OS reboot requires your
host's service manager or Docker's restart policy.

The worker schedules **Update all** at 03:00 Asia/Ho_Chi_Minh (UTC+7), with a
current-day catch-up after a late start. Set `DAILY_UPDATES_ENABLED=false` to disable
only the daily schedule; manually queued requests still run.

Manual, single-channel and video requests join the oldest active job. Each daily
request creates a separate persistent job with fresh tasks, so a multi-day batch
cannot swallow the next day's update. The worker processes jobs oldest first.
A PostgreSQL transaction lock serializes enqueue/finalization; a separate session
advisory lock allows only one worker to process jobs, including across calendar
days. If another worker starts it waits for ownership. Losing the lock connection
terminates the worker so it cannot continue without ownership.

`update_jobs`, `update_tasks` and `update_schedule` store requests and progress.
Each task checkpoints statistics, each video page, and each batch of up to 30
VidIQ scores. Data and checkpoints commit together. A worker restart resumes from
the last committed checkpoint (an interrupted page may be fetched again safely).
Web restarts and closed browser tabs do not interrupt the worker.

VidIQ uses all configured tokens, with separate cooldowns for stats and metrics.
`api_cooldowns` persists provider deadlines and worker availability. Retry-After
is respected across restarts; other failures use bounded exponential backoff.
After 20 consecutive failures at the same checkpoint a channel is marked failed;
other channels continue. Successful checkpoints reset the attempt counter.
Statistics requests are paced at least 60 seconds apart. The admin page shows
completion counts, pending requests, errors and worker availability. A new manual
batch can retry failures after the active batch finishes.

The old `daily_update_runs` table is retained as historical data; it is no longer
used to schedule work. Logs use `[Worker]`. No API credentials are stored in job rows.

Run unit tests with `npm test`. For an isolated PostgreSQL integration test, build
the worker, set `WORKER_INTEGRATION_TEST=1`, then run `npm test`. This test creates
and drops a randomly named test database, requiring CREATE DATABASE permission;
it does not modify application data.

All outbound VidIQ calls share a PostgreSQL-backed request gate, regardless of
endpoint or token. The next request waits at least 30 seconds after the previous
request finishes, including failures and token fallback. The web and worker share
this limit. A durable pre-dispatch deadline also survives a process crash. Existing
provider Retry-After deadlines and the 60-second channel-statistics pacing still
apply when they require a longer wait.
