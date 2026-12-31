# Night navigation: build briefs (temporary; removed before the Part B pull request)

## Every slice

You are the Sonnet build agent for slice B2, B3 or B4 (your prompt says which) of the night navigation series in gregochr/goldenhour. The plan is written and reviewed; you build it. Follow CLAUDE.md, except that this slice opens NO pull request: it lands on the integration branch claude/kind-ride-csma09, from which your checkout is branched. The server (GET /api/nights, showerName, interests) and slices B0 and B1 are already in it.

Read first: docs/engineering/night-nav-plan.md (whole; amendments win over earlier text), docs/design/night-nav/PROMPT-B-client.md (your sections), the mocks in docs/design/night-nav/, docs/engineering/frontend-test-standards.md, docs/engineering/screen-spec.md section 3 Controls, and `/api/nights` in docs/engineering/reference/api-endpoints.md. Then B0's code: frontend/src/utils/mapSequences.js, hooks/useNightNav.js (its `nightNav` object is your interface), hooks/useNights.js, components/map/NightChrome.jsx, components/map/SunNightSwitch.jsx.

Two other agents build the sibling slices at the same time (B2 switch and arrows; B3 Night view; B4 This week cards). Edit only the files the plan gives your slice, plus their tests. Do not edit components/MapView.jsx: if you need a prop or a change there or in another slice's file, first look for a way inside your own files; otherwise report it with the exact lines you need, and I will apply it. New files are fine.

Budgets: the entry CSS has about 67 bytes to spare, so night CSS goes only in map.css (or another lazily loaded sheet). No ceiling, eslint suppression, duplication or allowlist figure may rise. Delete what you replace: code, CSS, tests. No flags. Comments short; no development history in them.

Done means: the frontend's five commands in CLAUDE.md pass, plus `npm run check:entry` after the build, plus the E2E smoke specs your change touches (backend jar: `cd backend && ./mvnw -Plocal-dev -Dmaven.test.skip=true package`; recipe in docs/engineering/reference/dev-and-testing.md). Look at your work in the pre-installed Chromium (mocked API or the E2E sample backend, never a real forecast run or briefing build: those cost money) at 390x844, 320 wide with 200% text, 1280, and a foldable-open portrait, in light and dark. Do an adversarial self-review of the diff and fix what survives. Add one changelog.d entry named for your slice. Commit (conventional commits, no model names) and push to your own branch only. No pull request, no merge, no tags.

Push early: push a first complete version before the long gate runs, and poll gate logs every minute or two rather than in ten-minute sleeps. When done, message the session that created you (send_message to "@parent") with: head commit, gate results as actually seen, what you saw in a browser versus only tested, and anything wrong, missing or needed elsewhere.

## B2

YOUR SLICE, B2: the Sun | Night switch and the arrows (PROMPT-B sections 1, 2 and the header parts of 7; plan "Navigation (B0, B2)").
Own: components/map WindowControl*, useWindowControl, windowControlModel, mapBarProps, MapPhonePeek, MapPeekSheet*, mapPhonePeekProps, mapPeek, SunNightSwitch, and the E2E specs map-basemap-swap, map-window-menu-icons and ask. Delete the kind chip and KindChipAurora.test.jsx.
- The switch replaces the kind chip inside the window control: desktop before ‹; phone first in the picker row, with the pill shrunk to the time ("15:48 ⌄"). It must also draw outside WindowControl's "no events" return. Finish SunNightSwitch (event icon, "Night · Aurora"; at 320 wide icon and "Night" only, with the event in the accessible name). If moving it out of NightChrome is needed, that one removal in NightChrome.jsx is yours; the rest of that file is B3's.
- ‹ › step modeRows only. In Night, › is disabled on the last night with the description "Nights are forecast four days ahead"; ‹ on the first row as today. Never an older-day load in Night.
- The dropdown lists the current mode only, with the night rows' wording from the prompt ("Tonight · Aurora · Maybe", "Sun 3 · Quadrantids · Worth it", "Sat 2 · Not scored yet"); a METEOR night uses the served showerName from its topic where available, else "Meteors". The Lite aurora door leaves the list (B3 places it in the chip row).
- Phone bar: "Other windows" in Sun, "Other nights" in Night; the peek's next/other windows follow the mode.
- A regression test that the switch and arrows replace history and Back returns to where the reader came from.

## B3

YOUR SLICE, B3: the Night view (PROMPT-B sections 3, 4 and the matching parts of 7; plan "Night view (B3)" and "Aurora facts").
Own: NightChrome, mapHeader, useMapHeader, useMapField, the heat ramps, the legend, the map's topic chips and sky lines, and the List files the plan names (useShellMapList, shellSheetCard, ShellSpotList, WindowSpotSheet, WindowSpotCard, windowSpotBrowse, mapListReason, mapList and WindowFirstShell's wiring for them), new utils/nightCard.js. SunNightSwitch and its place in the window control are B2's.
- Every item under "Night view (B3)" in the plan, including: dark base in both themes from one `isNight`; Aurora | Dark sky chips; the meteor and aurora lines from served fields only; header from `byTier[active tier]` or the top level; List on nights ordered by the served `order`; Standout rules; "Not scored yet" from the served `scored`; the LITE Pro door in the Aurora chip's place; the event-only empty note.
- One late fact: /api/nights ranks only the night's latest dark-sky run, while /api/astro/conditions can still return an older row for a place. On a scored night, draw a dark-sky place whose id is missing from `darkSky.order` as unrated, so the field, labels, card, List and header agree. For LITE, `order` holds the picks only, so there keep today's gated treatment for places outside the picks.
- Remove from Sun maps: the Aurora chip and caption, and night kinds among a window's topic pills (NLC stays). Remove the light base for astro, the separate aurora map step, and the client Math.max licence for night bests (also its line in docs/engineering/reference/architecture-decisions.md, "Backend-heavy").

## B4

YOUR SLICE, B4: the This week cards (PROMPT-B section 5 and the card routing in 7; plan "This week cards (B4)", including its state table).
Own: fourDayTiles, WindowGlanceLanes*, windowGlanceLanesModel, mapDoor, mapOpenRequest, useMapDoors, useMapHandoffs, useShellWeekDoors, shellTables, heatStripModel, useHeatStripModel, WindowFirstHeatStrip, and the E2E spec this-week-days.
- PR 2846 (yellow warnings under the day's cards) has just reshaped several of these files and is in your base; keep its behaviour and tests.
- Aurora → Night on its date, Aurora layer; Meteors → Night on its date, Dark sky, titled from showerName and glance; NLC, SUPERMOON and LUNAR_ECLIPSE keep today's Sun route; sunrise, sunset and day topics unchanged. Doors emit {night: {date, layer}}, which B0's useNightDoor already follows.
- The dark-sky card for dark-sky readers only, on a night whose best in the active tier is rated 4 or 5, with every rule in the plan's last bullets. Interests come from useReaderSettings (B1) and nights from the briefing context's `nights` (B0). Card logic in a new util; keep it small, as This week is in the first paint.
- If WindowFirstShell needs a prop, B3 owns its List wiring only: keep your edits there to separate lines and report them.

Messages reach you only between turns, so never sit in one long sleep: run long gates in the background and end your turn, and you will be woken when they finish.
