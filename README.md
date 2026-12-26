# PhotoCast

AI-driven sunrise and sunset forecasting for landscape, wildlife, and coastal photographers. Pulls atmospheric and air quality data from Open-Meteo and CAMS, evaluates it with Claude, and returns dual colour-potential scores with plain-English reasoning — updated every 6-12 hours for up to 7 days ahead.

**Live:** [https://app.photocast.online](https://app.photocast.online)

[![CI](https://github.com/gregochr/goldenhour/actions/workflows/ci.yml/badge.svg)](https://github.com/gregochr/goldenhour/actions/workflows/ci.yml)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-yellow?logo=buy-me-a-coffee)](https://buymeacoffee.com/gregorychris)

---

## What it does

- Evaluates sunrise and sunset colour potential for any number of locations, T through T+7
- Two scores per event: **Red Sky Potential** (dramatic colour) and **Golden Hour Potential** (overall light quality), plus a 1-5 star rating
- Claude generates a plain-English explanation of the key factors driving the score
- Aerosol optical depth + PM2.5 proxy distinguishes warm dust from grey smoke — a competitive differentiator
- Location types: **Landscape** (colour scores), **Wildlife** (hourly comfort timeline, no AI cost), **Seascape** (scores + tide alignment), **Waterfall** (colour + comfort)
- **PhotoCast Planner** — Plan tab with a day × event heatmap matrix (next 6 solar events), sunrise/sunset sub-columns, aurora grid integration, and Claude-powered briefing evaluation
- **Aurora photography** — NOAA SWPC polling (Kp, OVATION, solar wind Bz), daytime forecast lookahead, aurora viewline overlay (OVATION nowcast), Bortle enrichment, weather triage, Claude interpretation
- **Cloud inversion scoring** — 0–10 likelihood from atmospheric data for valley/lake locations
- **Astro conditions** — nightly observing quality scores for dark-sky locations (cloud, visibility, moon)
- **Storm surge** — weather-driven surge calculation for coastal locations (inverse barometer + wind setup)
- **Lunar tide classification** — spring/king tides from lunar cycle, integrated into prompt and briefing
- Directional cloud sampling (3-point cone at 113 km + far-field at 226 km) with cloud approach risk detection
- Sunrise/sunset azimuth line on map — only the line for the selected event type is shown, reducing visual clutter
- Per-run-type model configuration — three independent configs (Very Short-Term, Short-Term, Long-Term), each selectable as Haiku/Sonnet/Opus via Admin UI
- Sky-rating eval harness (Operations → Sky Eval) for checking models against frozen fixtures
- Stores every evaluation so you can track how the forecast converges as the date approaches
- Outcome recording — Pro and Admin readers rate how a past sunrise or sunset turned out from the Map tab's location callout ("How was it?"); the older free-text `POST /api/outcome` endpoint has been removed. Ratings feed the calibration gate
- Self-registration with email verification and Cloudflare Turnstile CAPTCHA; sign-in by username or email, forgot/reset password, and in-app account deletion
- JWT-authenticated with ADMIN / PRO_USER / LITE_USER roles
- Notifications via email (Thymeleaf HTML templates) and Web Push (VAPID)
- Job run metrics with cost tracking and per-location failure detection
- Resilient API calls (Resilience4j) with exponential backoff retry and dead-letter mechanism
- Geographic regions for location grouping
- User home location with per-user drive times
- Mobile bottom sheet — on small viewports, tapping a marker opens a slide-up bottom sheet instead of a cramped Leaflet popup
- Star rating filter chips on map — toggle any permutation of 1-5 stars to show only matching locations
- Expandable health status widget with live SSE service probes (ADMIN), session expiry warnings

---

## Tech stack

| Layer | Technology |
|---|---|
| API | Spring Boot 4, Spring WebClient |
| AI evaluation | Claude (Haiku / Sonnet / Opus) via Anthropic Java SDK |
| Solar times | [solar-utils](https://github.com/gregochr/solar-utils) v2.1.0 (JitPack) |
| Weather data | Open-Meteo Forecast + Air Quality / CAMS APIs (free, no key) |
| Tide data | WorldTides API v3 (coastal locations, weekly refresh) |
| Database | PostgreSQL 17 in production; H2 for local dev and tests. Flyway migrations (V1–V129) |
| Security | Spring Security 7, stateless JWT (JJWT 0.12.6), Cloudflare Turnstile |
| Frontend | React 19, Vite, Tailwind CSS v4, Leaflet |
| Deployment | Docker + Cloudflare Tunnel (no open router ports) |
| Quality | Checkstyle, SpotBugs, JaCoCo (>=80%), ESLint, Vitest, Playwright |

---

## Prerequisites

- Java 25
- Node 20
- A GitHub personal access token with `read:packages` scope (for `solar-utils`)
- An Anthropic API key
- Docker (for production — not required for local dev)

---

## One-time setup

### 1. GitHub Packages token (for solar-utils)

```bash
cp settings.xml.example ~/.m2/settings.xml
# Edit ~/.m2/settings.xml and replace YOUR_GITHUB_TOKEN
```

Create a token at [github.com/settings/tokens](https://github.com/settings/tokens) with `read:packages` scope.

### 2. Configure the backend

```bash
cp backend/src/main/resources/application-example.yml backend/src/main/resources/application.yml
# Edit application.yml — set your Anthropic API key, JWT secret, and notification settings
```

---

## Running locally (no Docker)

The `local` Spring profile uses a file-based H2 database — no Docker or external DB required.

```bash
# Terminal 1 — backend
export ANTHROPIC_API_KEY=sk-ant-...
cd backend && ./mvnw spring-boot:run -Dspring-boot.run.profiles=local

# Terminal 2 — frontend
cd frontend && npm install && npm run dev
```

- UI: [http://localhost:5173](http://localhost:5173)
- API: [http://localhost:8082](http://localhost:8082)
- H2 console: [http://localhost:8082/h2-console](http://localhost:8082/h2-console) (JDBC: `jdbc:h2:file:./data/goldenhour`, user: `sa`, password: empty)

Trigger an initial forecast run:

```bash
TOKEN=$(curl -s -X POST http://localhost:8082/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"golden2026"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['accessToken'])")

curl -X POST http://localhost:8082/api/forecast/run \
  -H "Authorization: Bearer $TOKEN"
```

---

## Running with Docker (production)

The production stack runs as three Docker containers on a **Linux host** (`goldenhour-frontend` on port 80, `goldenhour-backend` on port 8082 and `goldenhour-db`, PostgreSQL 17, on the host's loopback only), with the database bind-mounted at `/home/gregochr/goldenhour-data/postgres`, and exposed publicly via Cloudflare Tunnel. (It ran H2 on a Mac until the Postgres migration; nothing in production has used H2 since.)

`docker-compose.yml` builds nothing: it runs the images that `.github/workflows/deploy.yml` builds for a release tag and pushes to `ghcr.io`, and that same workflow deploys them. To start the stack by hand on the host:

```bash
# Fetch the images and start
docker compose pull
docker compose up -d

# Check health
curl http://localhost:8082/actuator/health
```

A hand-run `docker compose pull` takes `:latest` and skips the database backup the deploy makes first.

The backend reads its secrets (`ANTHROPIC_API_KEY`, `JWT_SECRET`, `WORLDTIDES_API_KEY`, etc.) from `backend/.env`. `POSTGRES_PASSWORD` is substituted into `docker-compose.yml` itself, so it must be in the shell or in a `.env` file beside it. Neither file is in git.

Production runs **PostgreSQL** (`goldenhour-db`) on the Docker host, on a **bind mount** at `/home/gregochr/goldenhour-data/postgres` — not a named volume, and `docker-compose.yml` declares no top-level `volumes:` block at all. The distinction matters for backups: the data is a directory on the host you can read directly, so `docker volume ls` will not show it. (This paragraph previously described an H2 file covered by Time Machine — that has not been the production database since the Postgres migration, and relying on it as a backup story is what allowed the gap below to go unnoticed.)

Backups are taken by `scripts/backup-postgres.sh`, scheduled by `goldenhour-backup.timer` **on the Docker host** — the box where `docker ps` lists `goldenhour-db`, since the script needs that container. It keeps the last 7 daily and 4 weekly compressed dumps, and writes a `last-success` marker.

Set `OFFBOX_DEST` in the service unit to keep a second copy on separate hardware; without it, the backups sit on the same disk as the database they protect.

`.github/workflows/backup-verify.yml` checks every morning that a recent backup exists **and restores** — it loads the newest dump into a scratch Postgres container and counts rows, then opens a GitHub issue if either check fails. This is deliberately independent of the backup job: from 2026-03-16 to 2026-07-26 the backup ran nightly on the wrong host, exited 1 into a log nobody read, and went unnoticed for 132 days. A component's own exit status is not a monitoring strategy.

**A deploy does not update the backup script on the host.** The service runs `/home/gregochr/goldenhour/scripts/backup-postgres.sh`; a deploy installs only `rollback.sh` there, and the host's checkout is old, with a copy of this script that had been edited by hand (seen 2026-09-05). To update it, after the change is on `main` (and not around 02:00, when it runs), paste **one block at a time** and read what it says before the next.

**Never run the backup script with `sudo`.** It would leave a root-owned `.lock` in the backup folder, every later night would then fail, and the reason would show only in the systemd journal (`journalctl -u goldenhour-backup`). (`sudo systemctl start` below is fine: the service runs the script as `gregochr`.)

```bash
ssh gregochr@100.76.73.16
```

```bash
cd ~/goldenhour && systemctl cat goldenhour-backup.service     # note ExecStart and any Environment= lines
```

Fetch the new script beside the old one (no `git pull`: it changes files this host must keep):

```bash
cd ~/goldenhour && git fetch origin && git show origin/main:scripts/backup-postgres.sh > ~/backup-postgres.new && test -s ~/backup-postgres.new && grep -q '^dump_complete()' ~/backup-postgres.new && bash -n ~/backup-postgres.new && echo "new script ready" || { rm -f ~/backup-postgres.new; echo "NOT READY"; }
```

**Stop here unless it said `new script ready`.** Then compare:

```bash
cd ~/goldenhour && diff scripts/backup-postgres.sh ~/backup-postgres.new
```

**Stop here if the host copy does something the new one does not** (other folders, names, container, off-box copy). Then try the new script, before installing it, into a throwaway folder:

```bash
test -s ~/backup-postgres.new && BACKUP_DIR=~/backup-trial bash ~/backup-postgres.new; ls -l ~/backup-trial/daily/; cat ~/backup-trial/last-success; rm -rf ~/backup-trial
```

The trial does not use the service's `Environment=` lines, so it does not test the off-box copy or a changed container name. **Stop here unless it ended `Backup job complete`, listed a file dated today and printed today's time.** Then install, keeping the old copy:

```bash
cd ~/goldenhour && test -s ~/backup-postgres.new && cp -np scripts/backup-postgres.sh scripts/backup-postgres.sh.before-$(date +%Y%m%d) && chmod 755 ~/backup-postgres.new && mv ~/backup-postgres.new scripts/backup-postgres.sh && echo installed
```

**Stop here unless it said `installed`** (a warning from `cp` about `-n` is harmless). Then run it the way the timer does:

```bash
sudo systemctl start goldenhour-backup.service; ls -l ~/goldenhour-backups/daily/; cat ~/goldenhour-backups/last-success
```

If today's dump already existed, this run keeps it and takes none. So look again the next morning: a new dated file and that day's time.

---

## Authentication

All API endpoints except `/api/auth/**` require a valid JWT.

**Default admin credentials (local H2 profile only):** `admin` / `golden2026`

> These exist only when you run with the `local` profile. On any Postgres environment the app disables that
> password at startup; see `DEVOPS.md` ("Default Credentials") for how to set a real admin password.

Users can self-register at the login page — email verification is required, and Cloudflare Turnstile protects against bots. Admins can also create users directly.

### Roles

| Role | Access |
|---|---|
| `ADMIN` | All endpoints + Operations tab (users, regions, job metrics, model selection) |
| `PRO_USER` | 3-day forecast, all scores, outcome recording, rating past windows |
| `LITE_USER` | 3-day forecast, star rating only |

---

## Key API endpoints

### Auth

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/login` | None | Exchange a username-or-email and password for access + refresh tokens |
| `POST` | `/api/auth/refresh` | Refresh token | Issue a new access token (rotates refresh token) |
| `POST` | `/api/auth/logout` | Bearer | Revoke refresh token |
| `POST` | `/api/auth/change-password` | Bearer | Change own password |
| `POST` | `/api/auth/register` | None | Self-register with email verification |
| `POST` | `/api/auth/resend-verification` | None | Resend verification email (rate-limited) |
| `POST` | `/api/auth/verify-email` | None | Verify email with token from link |
| `POST` | `/api/auth/set-password` | None | Set password for verified user (auto-login) |
| `POST` | `/api/auth/forgot-password` | None | Email a one-hour password-reset link (always the same answer) |
| `POST` | `/api/auth/reset-password` | None | Redeem a reset link and set a new password (auto-login) |
| `DELETE` | `/api/user/account` | Bearer | Delete own account (password required; not admins) |
| `POST` | `/api/user/settings/home/reverse` | Bearer | Nearest UK postcode to a point ("Use my location") |
| `PUT` | `/api/user/settings/postcode-prompt-dismissed` | Bearer | Record that the sign-in postcode prompt was dismissed |
| `PUT` | `/api/auth/marketing-emails` | Bearer | Toggle marketing email opt-in |

### Forecast

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/forecast` | Bearer | T through T+7 for all locations |
| `POST` | `/api/forecast/run` | ADMIN | On-demand short-term evaluation run |
| `POST` | `/api/forecast/run/very-short-term` | ADMIN | Very short-term (T, T+1) |
| `POST` | `/api/forecast/run/short-term` | ADMIN | Short-term (T, T+1, T+2) |
| `POST` | `/api/forecast/run/long-term` | ADMIN | Long-term (T+3 through T+7) |

### Locations, regions & outcomes

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/locations` | Bearer | All persisted locations |
| `POST` | `/api/locations` | Bearer | Add a new location |
| `PUT` | `/api/locations/{name}/reset-failures` | ADMIN | Re-enable an auto-disabled location |
| `GET` | `/api/regions` | Bearer | All regions |
| `POST` | `/api/regions` | ADMIN | Create a region |
| `PUT` | `/api/regions/{id}` | ADMIN | Update a region |
| `PUT` | `/api/regions/{id}/enabled` | ADMIN | Enable/disable a region |

### User management (ADMIN only)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/users` | ADMIN | List all users |
| `POST` | `/api/users` | ADMIN | Create a user |
| `PUT` | `/api/users/{id}/enabled` | ADMIN | Enable or disable a user |
| `PUT` | `/api/users/{id}/role` | ADMIN | Change a user's role |
| `PUT` | `/api/users/{id}/reset-password` | ADMIN | Generate a temporary password |
| `DELETE` | `/api/users/{id}` | ADMIN | Delete a user (sends notification email) |

### Metrics & model selection (ADMIN only)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/metrics/job-runs` | ADMIN | Pageable list of scheduled job runs |
| `GET` | `/api/metrics/api-calls` | ADMIN | API call log with costs and timings |
| `GET` | `/api/models` | Bearer | Available models and per-run-type active models |
| `PUT` | `/api/models/active` | ADMIN | Set active model for a run type |

### Aurora

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/aurora/status` | Bearer | Current aurora alert level, Kp, OVATION data |
| `GET` | `/api/aurora/locations` | Bearer | Scored aurora locations with Bortle/cloud/moon |
| `GET` | `/api/aurora/viewline` | Bearer | OVATION nowcast southernmost visibility boundary |
| `POST` | `/api/aurora/admin/enrich-bortle` | ADMIN | Trigger Bortle light pollution enrichment |
| `POST` | `/api/aurora/admin/run` | ADMIN | Trigger immediate NOAA cycle |
| `POST` | `/api/aurora/admin/reset` | ADMIN | Reset aurora state machine to IDLE |

### Briefing & Plan

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/briefing` | Bearer | Current briefing (heatmap data) |
| `POST` | `/api/briefing/run` | ADMIN | Force briefing refresh |
| `GET` | `/api/briefing/evaluate/scores` | Bearer | Cached briefing evaluation scores, per region |
| `DELETE` | `/api/briefing/evaluate/cache` | ADMIN | Clear cached briefing evaluation scores |

### Astro conditions & user settings

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/astro/conditions` | Bearer | Nightly observing quality for dark-sky locations |
| `GET` | `/api/astro/conditions/available-dates` | Bearer | Available astro condition dates |
| `GET` | `/api/user-settings` | Bearer | Get user home location and drive times |
| `PUT` | `/api/user-settings` | Bearer | Update user home location and drive times |

---

## Running tests

```bash
# Backend (JUnit 5, >=80% coverage enforced by JaCoCo)
cd backend && ./mvnw clean verify

# Frontend component tests (Vitest)
cd frontend && npm test

# Frontend end-to-end (Playwright — requires app running)
cd frontend && npm run test:e2e
```

---

## solar-utils dependency

[solar-utils](https://github.com/gregochr/solar-utils) is a shared library published to GitHub Packages. It is pulled automatically by Maven — no manual build required. See the one-time setup section above for the token requirement.

Public API (v1.2.0): `sunrise`, `sunset`, `civilDawn`, `civilDusk`, `solarNoon`, `dayLengthMinutes`, `sunriseAzimuth`, `sunsetAzimuth`.

---

## Made with ☕ by Chris

[Buy me a coffee](https://buymeacoffee.com/gregorychris) · [GitHub Sponsors](https://github.com/sponsors/gregochr)
