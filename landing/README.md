# landing — the marketing site at photocast.online

Plain static HTML, one stylesheet and three small scripts. **No build step and no bundler.** Open
`index.html` in a browser and what you see is what ships.

The site has no test suite of its own, but the repository checks it: Vitest tests under
`frontend/src/test/` (`landing*.test.js`, `guide*.test.js`) read these pages from disk and pin the
pricing against the guide's Lite/Pro table, links and anchors, the typography rule (Figtree only), the site's contrast and the guide's colour keys, the guide's
section ids and screenshots, and the engineering page's contents, figure, script and published gate
numbers. Run them with `cd frontend && npx vitest run src/test/landing*.test.js src/test/guide*.test.js`.
They run in CI's frontend job whenever a change counts as code (see below); a change only to the
pages at this directory's top level skips that job, so run them locally first.

```
index.html              the marketing page
field.html              "From the field": real mornings, newest first (see the editorial guide, rule 4)
faq.html                privacy.html   terms.html   acknowledgements.html
guide/                  the user guide: twelve pages (plus two redirect stubs), guide.css, guide.js, guide-search.js, shots/*.webp
photocast.css           the shared skin for all five pages
home.css                rules for index.html and field.html (kept apart: they style bare elements like section)
viewer.js               the image viewer (any page with an a.zoom link; plain JS, no dependencies)
home.js                 index.html: the story rotator, and phone-only enhancements (plain JS, no dependencies)
engineering.js          marks the current section in engineering.html's contents list (plain JS, no dependencies)
favicon.svg  favicon.png  apple-touch-icon.png   shot-*.webp  field-*.webp (the page screenshots and photographs)
Dockerfile              docker-compose.yml   nginx.conf
```

**Before changing any copy here, read `docs/engineering/website-editorial-guide.md`.** Screenshots awaiting
production captures are listed in `docs/engineering/landing-screenshots-to-replace.md`.

`app.photocast.online` (the React app) is a **different** site, in `frontend/`, deployed a
completely different way. Nothing here is involved in that.

## Releasing it

**The landing site is not part of the tagged release.** `.github/workflows/deploy.yml`
fires on a `v*` tag and builds exactly two images, backend and frontend — it never
looks at this directory. So cutting a version tag does not publish a landing change,
and publishing a landing change does not need a version tag. The two are independent.

CI does not build or deploy it, but a change under `landing/guide/`, `nginx.conf`, `Dockerfile` or
`security-headers.conf` runs the frontend suite (which pins the nginx headers) and the landing
`nginx -t` step plus the access-log canary. A change to `terms.html` also runs the suites: its
"Last updated:" date must match `TermsConstants.CURRENT_TERMS_VERSION` in the backend. The container
is built **on the production host** from the files in this directory, and the release is a command you
run from your laptop:

```bash
./release-landing.sh                  # deploy origin/main
./release-landing.sh --ref my-branch  # deploy an unmerged branch (it warns you)
./release-landing.sh --dry-run        # preflight + show the diff, change nothing
./release-landing.sh --rollback       # list the host's rollback images; --rollback TAG restores one
```

It checks that every asset the pages reference has a `COPY` line, shows what will change on the
host, asks one question, tags the running image for rollback, rebuilds, smoke-tests every page and
asset (and the served stylesheet's hash) on the host, then checks `https://photocast.online`. A
failed smoke test prints the rollback command and does not roll back by itself. Rollback restores
the image, not the host's `landing/` files.

⚠️ **Do not run a full `git pull` on the host, and delete `~/goldenhour/deploy-landing.sh`,
which does.** Verified on the host 2026-09-05: `~/goldenhour` sits on `main` roughly **1,235
commits behind** `origin/main`, and carries four *hand-edited, uncommitted* production config
files — `docker-compose.yml`, `nginx.conf`, `backend/src/main/resources/application-prod.yml`
and `scripts/backup-postgres.sh` (which no deploy updates: the steps are in the root `README.md`, under the backups
paragraph). A `git pull origin main` would try to merge 1,235 commits
across exactly those paths, and `deploy-landing.sh` runs under `set -e`, so a conflict aborts
it part-way. Production config is the last thing that should be in a half-finished merge. This
is the same staleness `.github/workflows/deploy.yml` works around by reading files out of the
tag (`git show "$TAG":nginx.conf`) rather than trusting the checkout. (The script is named
`release-landing.sh` so it cannot collide with that host file.)

### Fallback: by hand

`release-landing.sh` does exactly this and never anything more. Check out **only this directory**,
which needs no merge and cannot touch those files:

```bash
ssh gregochr@100.76.73.16
cd ~/goldenhour

# tag the running image first — `--no-cache` below orphans it, and it is the only rollback
docker tag "$(docker inspect -f '{{.Image}}' photocast-landing)" photocast-landing:rollback-$(date +%Y%m%d)

git fetch origin main                  # or a branch, to deploy before merge
git checkout FETCH_HEAD -- landing/    # ONLY landing/; HEAD does not move

cd landing && docker compose build --no-cache && docker compose up -d --force-recreate

for p in / faq.html privacy.html terms.html acknowledgements.html photocast.css; do
  printf "%-24s %s\n" "$p" "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8085/$p)"
done
```

All 200; `photocast.css` returning 404 means the `COPY` line is missing again. To roll back, retag
the saved image as `landing-landing:latest` and `docker compose up -d --no-build --force-recreate`.

The container listens on **8085**; Cloudflare Tunnel maps `photocast.online` to it. The tunnel's
routing config lives on the host (`~/.cloudflared/`), not in this repo.

## Adding a file

⚠️ **`Dockerfile` copies every root file by name, one `COPY` per line.** The one exception is
`guide/`, which is copied as a directory (`COPY guide/ …`): a file added under `guide/` needs no `COPY`
line. Every other new asset that is not added there is missing in production while looking
perfectly fine locally — the page renders from disk in your browser and from the image
in the container, and only the container is short a file. This has already bitten once:
`photocast.css` arrived without a `COPY` line and would have shipped every page unstyled.

Add the `COPY` line in the same commit as the file (not needed under `guide/`).

**Asset URLs are fingerprinted at image build.** nginx and Cloudflare cache css/js/images for 30
days under fixed URLs, so a changed file would be masked. A `RUN` step in `Dockerfile` hashes each
`*.css *.js *.webp *.png *.svg` (and `guide/shots/*.webp`, which the home page also shows) and rewrites its
exact quoted reference in the pages to `"file?v=<hash>"`. A root page that references an asset in any other
subfolder needs that folder added to the loop.
The source HTML keeps plain URLs (local previews are unchanged), and plain paths are still served.

**Caching split.** HTML is served `Cache-Control: no-cache` (revalidated on every visit, a cheap 304), so a
deploy is seen at once; fingerprinted assets are cached for 30 days. The security headers live in
`security-headers.conf` (included at server level and in each location) because a location with its own
`add_header` stops inheriting the server-level ones. They are `X-Frame-Options`, `X-Content-Type-Options`,
`Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` and a `Content-Security-Policy` sized
to what the pages load (same-origin scripts, no inline script; same-origin styles, no inline style: the
`<style>` block and `style=""` attributes became classes, and a Vitest test keeps them out; Google Fonts). A page that starts loading anything else
(another script host, an iframe, a form post elsewhere) must widen the policy in the same change.
There is deliberately no `Strict-Transport-Security`: that is a long-lived commitment for the owner to make.

The live `photocast.css` still needs a one-off Cloudflare purge to clear the copy cached under the
old plain URL. That only matters for the plain URL: once fingerprinted URLs ship, nothing requests it.

## From the field

`field.html` holds one `<section class="field-entry" id="...">` per morning, newest first. It loads `home.css` and
`viewer.js` but not `home.js`, so every picture shows at every width. The Hadrian's Wall story lives there, word for
word. The home page's `#field` section rotates one slide per story (`home.js`, styles in `home.css`): a new story is
one more `<article class="slide">`, newest first, plus its images' `COPY` lines. The photo frame is 4:3; a portrait
photograph may need an `object-position` class of its own (see `.pos-hauxley`). Without script the slides stack.

## Guide pages

`guide/` holds the user guide, served at `https://photocast.online/guide/`. The app's help panel (a
later phase) frames these pages with `?embed=1`; `guide.js` is the embed mode and posts the page title
to the app. `nginx.conf` maps `/guide/` documents to `frame-ancestors https://app.photocast.online` and no
`X-Frame-Options` (every other page keeps `SAMEORIGIN` and `frame-ancestors 'self'`).
`/guide` redirects to `/guide/`. The fingerprint step in the `Dockerfile` also runs inside `guide/`
(its own assets and `../photocast.css`, `../favicon.png`).

Deploy the landing site before any app release that opens the guide panel; until then /guide/ refuses to be framed.

**Section-id contract.** The app opens exactly these `page#section` ids, and a frontend test checks
each exists in `guide/`. Rename one here and it must change in the app too: `planning#lens`,
`this-week#bestbet`, `reading-the-forecast#fixed`, `reading-the-forecast#colour`,
`reading-the-forecast#fiery`, `further-ahead#new`, `further-ahead#topics`, `further-ahead#tides`, `map#window`,
`map#filters`, `map#hot-topics`, `map#tide`, `night-sky#alerts`, `night-sky#aurora-map`,
`ask-photocast#typed`, `settings#sub-regions`, `settings#drive`, `settings#radius`, plus the pages
`planning`, `this-week`, `further-ahead`, `map`, `ask-photocast`, `settings`.

**Retired pages (one screen, O4a).** `at-a-glance.html` and `coming-up.html` are now redirect stubs
(a meta refresh plus `moved.js`, which keeps the old `#section`, mapping `coming-up#list` and `#watchlist`
to `#further-ahead` and `#your-places`, and the `?embed=1`). Both became `planning.html` ("Planning a shoot"),
which carries every id the two pages had. They are not in `GUIDE_PAGES` or the search index. **Deploy the landing
site (`release-landing.sh`) before any app build that links `planning.html`**, or those in-app links 404.

**The planning split (landing-guide-plan G1).** `planning.html` keeps the overview; the This week and Further
ahead sections moved to `this-week.html` and `further-ahead.html`. `moved.js` (loaded early by `planning.html`)
holds the one map of moved ids and redirects `planning.html#<id>` (also on `hashchange`), keeping the query
string, and the two retired stubs go straight to the page that holds the id. Deploy the landing site before any
app build that links `this-week` or `further-ahead`.

**Filling a placeholder screenshot.** Placeholders (`further-ahead#shot-warn-coming-up`,
`weather-warnings#shot-warn-ask`, `weather-warnings#shot-warn-stale`) are `<figure id="shot-…">`
blocks holding a `<div class="ph">`. Add the WebP to `guide/shots/`, replace the `ph` div with an
`<img src="shots/name.webp" width height alt>` like its neighbours, and deploy; no `COPY` line is needed.

**Retaking the guide's screenshots.** `frontend/scripts/guide-shots/capture.mjs` retakes the local-build
`guide/shots/*.webp` (never the `field-*.webp` photographs) from a local build at 2× and writes them in place, so the
pages and their `width`/`height` attributes stay as they are unless a shot's size changes. A shot that shows a Met
Office weather warning (`WARNING_SHOTS` in `shots.mjs`) is taken twice, dark and then light, and the light picture is
written beside the dark one with a `-light` suffix (see "Light pictures" below). It signs in as the seeded
`pro` reader on the E2E-safe stack (`bash scripts/e2e-smoke-backend.sh` on :8083 and `vite preview` on :4173; the header
comment has the exact commands) and intercepts the API to add what the seed lacks (hot topics, a tide curve, an
aurora alert, a quiet day, a watched date), so every rating in the shots is illustrative. The mock content lives
beside it in `mock-data.mjs` and `mock-topics.mjs`. No date in it is fixed: day 0 is today's UK civil date (the
backend's first served day), the browser clock is set to 06:30 or 11:00 UK on it, and every mock and every card label
is a day offset from it (`dayIso(n)`, `dayShort(n)`, `cardLabel` in `shots.mjs`), so a shot opens the same window
whatever day it is retaken. Alt text for a retaken shot should therefore name no date or weekday that would drift
("Today", "Tomorrow"). It needs `cwebp` (libwebp), found at `$CWEBP` (an absolute path) or `/opt/homebrew/bin`, `/usr/local/bin` or `/usr/bin`; run `node scripts/guide-shots/capture.mjs
name` for one shot. An annotated figure (`.anno`) is cropped by the script but pinned in `guide.css`: after a retake,
check each numbered pin still sits on the element its key names and move it by its `xy-` class. The script is not
part of any CI job or test run. It runs full Chromium in new headless (`channel: 'chromium'`; `npx playwright install chromium`), because Playwright's default headless shell draws bright 1px lines along the basemap's tile edges.

**Light pictures.** The app follows the system's colour scheme, and so do these pictures: a page serves one as
`<picture><source media="(prefers-color-scheme: light)" srcset="x-light.webp"><img src="x.webp" …></picture>`, and
`viewer.js` enlarges the same one. Both files are the size the `<img>` states. A new root file needs its `COPY` line
in the `Dockerfile` (`map-phone-light.webp` has one); files under `guide/` need none. `guideShotPlaceholders.test.js`
fails if the pages, the files and `WARNING_SHOTS` disagree.

**Retaking the pictures that show a warning** (eleven, each dark and light), from the repository root:

```bash
(cd backend && python3 -I ../scripts/with-build-lock.py ./mvnw -Plocal-dev -Dmaven.test.skip=true package)
cd frontend && npm ci && npm run build
bash scripts/e2e-smoke-backend.sh &
VITE_API_TARGET=http://127.0.0.1:8083 npx vite preview --host 127.0.0.1 --port 4173 --strictPort &
until curl -sf http://127.0.0.1:8083/actuator/health/container >/dev/null; do sleep 2; done
node scripts/guide-shots/capture.mjs --warnings
```

Then stop the two background jobs (`kill %1 %2`). Where Playwright's own Chromium is not installed, put
`E2E_CHROMIUM_PATH=/path/to/chrome` before the `node` command. The warnings are the seeded ones (`E2eWarningFixture`):
a Yellow rain warning on tomorrow's sunset and an Amber wind warning on the sunset after, so the shots open those
windows. Their issue and update times are the moment the backend was seeded.

These pictures draw the **real Esri basemap** (the other shots keep a flat stub), so the run needs to reach
`server.arcgisonline.com`. Node fetches each tile once per run and hands it to the browser, through `HTTPS_PROXY`
where one is set (a proxy with its own certificate authority needs `NODE_EXTRA_CA_CERTS`), and each shot waits until
every tile has arrived; a tile that cannot be fetched fails the shot. The run opens 22 sessions and takes several
minutes.

**Production captures.** In `guide/shots/`, `tide-match.webp` (2026-12-23) is taken from production, as is
`landing/shot-ahead.webp` (2026-12-30); `this-week-phone` was once one and has since been retaken locally. The script
never takes `tide-match`. It does know `shot-ahead` and `this-week-phone`, so a run with no names skips them
(`PRODUCTION_CAPTURES`); naming one retakes it and overwrites the file. The eleven warning pictures (`WARNING_SHOTS`) are
production captures too (2027-01-02), so `--warnings` replaces them with samples: run it only when that is wanted.
`map-phone-home` writes `landing/map-phone.webp`.

## A note on the skin

`photocast.css` is deliberately written as one-line rules; do not reformat or minify it.
Its tokens are the app's Fell tokens (`frontend/src/index.css`, `palette.js`), named by role (`--bg`, `--panel`,
`--surface`, `--chip`, `--ink`, `--ink-2`, `--ink-3`, `--line`, `--on`, `--focus`) and re-synced from there rather
than re-tuned here. Dark is the default; the light values apply under `prefers-color-scheme: light`, with no
toggle. Figtree is the only typeface (Google Fonts, `ital,wght@0,400..800;1,400..600`): headings 800, labels 600
in sentence case, no monospace, no uppercase, no letter-spaced caps. The interactive accent is the app's `on`
control (`--on` = `--color-on`, hover `--on-hover`), not amber. A verdict is grey, amber or orange, as in the app:
the guide's example verdicts follow it (*Worth it* `--verdict-5` on a wash of the same orange, *Maybe*
`--verdict-4` on a wash of the same amber, *Poor* `--ink-3` on a faint hatch). The guide's colour keys (`.ramp`,
`.ramp-night`, `.sw-tide`) switch with the theme and are pinned to `palette.js` by
`frontend/src/test/landingGuideKeys.test.js`. Site text and focus contrast is pinned by
`landingSiteContrast.test.js`, which reads the tokens from `photocast.css` itself. Screenshots sit on a surface
plate with a hairline and a `#0E141B` backing (they are dark captures), with no device frame. Shadows appear in
light only, on plates.

The masthead nav rules are scoped `.mast nav a:not(.btn)` rather than `.mast nav a`.
That `:not(.btn)` is load-bearing: without it the descendant selector (specificity 0,1,2)
out-specifies `.btn` (0,1,0) and repaints the sticky "Start free" call to action in
`--ink-2` on its `--on` fill, which is ink on ink and unreadable. Keep the exclusion on any rule under `.mast nav a` that sets colour.
