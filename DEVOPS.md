# Golden Hour — Developer Scratchpad

## Ports

| Service | Port |
|---------|------|
| Backend (Spring Boot) | 8082 |
| Frontend (Vite dev) | 5173 |

Frontend proxy target defaults to `http://localhost:8082` in `vite.config.js`.

## Kill Processes

```bash
# Kill backend (Spring Boot — local dev on 8082, Docker prod on 8082)
lsof -ti:8082 | xargs kill -9

# Kill frontend (Vite dev server on port 5173)
lsof -ti:5173 | xargs kill -9

# Kill both
lsof -ti:8082 | xargs kill -9; lsof -ti:5173 | xargs kill -9
```

## Start Services

```bash
# Start backend (from backend directory, with local H2 profile — port 8082)
cd backend && ./mvnw spring-boot:run -Dspring-boot.run.profiles=local

# Start frontend (from frontend directory)
cd frontend && npm run dev
```

## Run Tests

> **Docker must be running for any backend command that reaches the `test` phase.** Five classes extend
> `IntegrationTestBase` and start a `postgres:17-alpine` Testcontainer (Flyway against the real production
> engine). There is no failsafe plugin and no surefire exclusion, so they run in the ordinary `test` phase —
> `./mvnw test` and `./mvnw clean verify` both need Docker Desktop up. With Docker stopped you get an opaque
> `Could not find a valid Docker environment` stack trace, not a skip. `./mvnw compile` and single-class runs
> of ordinary unit tests need no Docker.

```bash
# Backend: all tests + coverage check (needs Docker)
cd backend && ./mvnw clean verify

# Backend: tests only (no coverage) — still needs Docker
cd backend && ./mvnw test

# Frontend: unit tests (Vitest)
cd frontend && npm test

# Frontend: E2E tests (Playwright) — requires backend + frontend running
cd frontend && npm run test:e2e

# Frontend: E2E with UI (opens headed browser)
cd frontend && npx playwright test --headed

# All tests (run sequentially in separate terminals)
# Terminal 1: backend tests
cd backend && ./mvnw clean verify
# Terminal 2: frontend tests
cd frontend && npm test
# Terminal 3: E2E tests (after starting backend + frontend in separate terminals)
cd frontend && npm run test:e2e
```

## Database

```bash
# Reset local H2 database (delete files)
rm backend/data/goldenhour.mv.db backend/data/goldenhour.lock.db

# Access H2 console while backend is running (local dev)
# URL: http://localhost:8082/h2-console
# JDBC URL: jdbc:h2:file:./data/goldenhour
# User: sa
# Password: (empty)
```

## API Testing

```bash
# Login and get tokens (local H2 only: the default admin exists on the local profile alone, see
# "Default Credentials" below; on any other environment use your own account's password)
curl -s -X POST http://127.0.0.1:8082/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"golden2026"}' | python3 -m json.tool

# Get forecast (requires token from above)
TOKEN=eyJ... # paste from login response
curl -s http://127.0.0.1:8082/api/forecast \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool

# Trigger forecast run
curl -s -X POST http://127.0.0.1:8082/api/forecast/run \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool

# Get all locations
curl -s http://127.0.0.1:8082/api/locations \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool
```

## Linting & Code Quality

```bash
# Backend: checkstyle + SpotBugs (full verify — needs Docker)
cd backend && ./mvnw clean verify

# Backend: Checkstyle alone — fails fast (~15s), no Docker
cd backend && ./mvnw checkstyle:check -q

# Frontend: ESLint check
cd frontend && npm run lint

# Frontend: ESLint fix (auto-correct)
cd frontend && npm run lint -- --fix
```

## Build & Preview

```bash
# Frontend: build production bundle
cd frontend && npm run build

# Frontend: serve production build locally (port 4173)
cd frontend && npm run preview
```

## Git Workflow

```bash
# View recent commits
git log --oneline -10

# Amend last commit (before pushing)
git commit --amend --no-edit

# Reset unstaged changes
git checkout .

# Reset local commits (keep changes, undo commits)
git reset --soft HEAD~1

# Hard reset to remote (discard all local changes)
git reset --hard origin/main
```

## Useful URLs (when services are running)

- Frontend: http://localhost:5173
- Backend API: http://127.0.0.1:8082
- H2 Console: http://localhost:8082/h2-console
- Spring Actuator Health: http://localhost:8082/actuator/health
- Playwright HTML Report: `frontend/test-results/` (after running E2E tests)
- **Production frontend**: https://app.photocast.online
- **Production API**: https://api.photocast.online

## Docker (Production)

Production runs on a **Linux host** — not this Mac, and not macOS at all since ~2026-03-16. Run these
there (SSH target in `.github/workflows/deploy.yml`), from `~/goldenhour`.

```bash
# Pull the published images and start. The root docker-compose.yml has no build
# blocks — images come from ghcr.io/gregochr/goldenhour-{backend,frontend}:latest.
docker compose pull
docker compose up -d

# Check status
docker compose ps
docker logs goldenhour-backend --tail 50
docker logs goldenhour-frontend --tail 20

# Restart onto a new release
docker compose pull && docker compose up -d

# Health check
curl http://localhost:8082/actuator/health
```

Production data lives on that Linux host: Postgres 17 bind-mounted at
`/home/gregochr/goldenhour-data/postgres`, application logs at `/home/gregochr/goldenhour-data/logs`.
(Production migrated H2 → Postgres, and the old `/Users/gregochr/...` paths were an Ubuntu host wearing
macOS-shaped clothing — moved back in #310. Backups run from a systemd timer on the same host, not
`launchctl` on the Mac; see `scripts/backup-postgres.sh`.)

## Cloudflare Tunnel

> ⚠️ **The commands below are the original macOS (Mac mini) setup and have NOT been re-verified since
> production moved to the Linux Docker host.** `launchctl` and `/Library/Logs` do not exist on that host.
> Establish which machine actually runs `cloudflared` today before trusting either set. On the Linux host
> the equivalents are `systemctl status cloudflared`, `journalctl -u cloudflared -f`, and
> `sudo systemctl restart cloudflared`.

```bash
# --- legacy macOS host ---
# Check the tunnel service is running
sudo launchctl list | grep cloudflare   # should show a PID

# View tunnel logs
tail -f /Library/Logs/com.cloudflare.cloudflared.out.log
tail -f /Library/Logs/com.cloudflare.cloudflared.err.log

# Restart the tunnel service
sudo launchctl stop com.cloudflare.cloudflared
sudo launchctl start com.cloudflare.cloudflared

# Tunnel details
# Name: photocast
# ID:   714c39a4-880f-44d7-a6e9-0a339b5224ac
# Config: ~/.cloudflared/config.yml
```

## Quick Restart Both Services

```bash
# In one command (foreground backend, background frontend)
lsof -ti:8082 | xargs kill -9 2>/dev/null; \
lsof -ti:5173 | xargs kill -9 2>/dev/null; \
sleep 1 && \
(cd frontend && npm run dev > /tmp/frontend.log 2>&1 &) && \
sleep 2 && \
(cd backend && export ANTHROPIC_API_KEY=sk-ant-...; ./mvnw spring-boot:run -Dspring-boot.run.profiles=local)
```

## Default Credentials

- **Username**: `admin`
- **Password**: `golden2026`

These are for the **local H2 profile only** (`LocalAdminSeeder` seeds them into an empty database). They can
never sign in anywhere else: the Flyway `V10` migration still inserts that row on a Postgres database, but
`DefaultCredentialGuard` runs at every startup on every profile except `local` and neutralises any ADMIN
whose password is still `golden2026`. It sets a hash no password matches, bumps the credential version
(every live access token dies), revokes every refresh token and sets `password_change_required`, then logs
`Default admin password was still in use for '<user>' — sign-in disabled`. It never stops the app starting.

If the only admin was neutralised, recover in this order:

1. **Another ADMIN** sets a temporary password: `PUT /api/users/{id}/reset-password`.
2. **Forgot password**, if the admin row has an email address.
3. **psql**, last resort. The hash goes in as a psql variable, because a BCrypt hash is full of `$`, which an
   unquoted heredoc would expand and corrupt (the same trick as `.github/workflows/zap.yml`):

   ```bash
   HASH=$(htpasswd -nbBC 10 '' 'NewPass!1' | tr -d ':\n')
   docker exec -i goldenhour-db psql -U goldenhour -d goldenhour -v hash="$HASH" <<'SQL'
   UPDATE app_user SET password = :'hash', password_change_required = TRUE WHERE username = 'admin';
   SQL
   ```

   Sign in with that password; the app then asks for it as the current password and requires a new one.

**Locked out by failed sign-ins?** An account, or a name with none, refuses sign-in for the rest of a
15-minute window after 10 failed attempts (HTTP 429, even with the right password). A missing or blank password
is a 400 and is not counted. The counters are in memory only: wait out the window,
or restart the backend container (`docker restart <backend container>`) to clear them at once.

- **JWT Access Token Expiry**: 24 hours
- **JWT Refresh Token Expiry**: 30 days

## Environment Variables

```bash
# Required for backend
export ANTHROPIC_API_KEY=sk-ant-...

# Optional (defaults in application-local.yml)
export JWT_SECRET=bG9jYWwtZGV2LXNlY3JldC1rZXktZm9yLXRlc3Rpbmctb25seQ==
```
