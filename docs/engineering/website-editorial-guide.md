# Website editorial guide

Applies to the public site in `landing/`: the home page, the FAQ and the user guide. Legal pages
(`privacy.html`, `terms.html`) and the two reference pages follow their own needs, but should not
contradict anything here.

Each public page has one job:

- **The home page** explains what PhotoCast can do for photographers.
- **Behind the forecast** (`how-its-built.html`; the URL is kept for inbound links) is about forecast
  confidence: how the forecasts are checked against what the sky did, how changes are checked before
  release, and how personal data is protected, in plain English, for photographers. It never claims
  an accuracy the evidence does not support.
- **The engineering behind PhotoCast** (`engineering.html`) is about engineering confidence: the
  technical disciplines, gates and limitations, in full, for engineers. Detail that a photographer
  does not need (thresholds, tool names, workflow mechanics) lives here, not on Behind the forecast.

## The voice is part of the product

PhotoCast is written by a landscape photographer for other landscape photographers. The voice is
warm, knowledgeable and quietly confident; British English; accessible to beginners without
talking down to anyone; honest about forecasting uncertainty without apologising for it. That
voice took real effort to develop and is a deliberate part of PhotoCast's identity.

The home page answers "why would I go out with my camera?". The guide answers "how do I use
this?". Keep the two apart.

## Forecast verification is part of the identity

PhotoCast's forecasts are actively examined: past sunrises and sunsets are rated again, disappointing
forecasts are investigated against a reconstruction of what the weather actually did, established
cases guard against an improvement making something else worse, and photographers' "How was it?"
ratings are weighed as evidence. Say so, in ordinary language, on the home page ("Checking the forecast against
the sky") and in full on Behind the forecast.

- Describe the process and what it has found, never a result it has not established. No overall
  accuracy figure is published, so none is implied ("accurate", "reliable", "proven" forecasts).
- No comparative or exclusive claims: not "more accurate than", not "the only app that checks".
- Ratings from photographers are self-selected and not necessarily representative of all forecasts. Present
  them as useful evidence about real conditions, not as a measure of overall accuracy.
- A reconstruction of past weather (ERA5) is built from observations and a weather model; call it a
  reconstruction, not "the observations". "Recorded weather" is fine where the page, or the
  page it links to, says how it was put together.
- A case study of a real investigation is welcome, but only from a documented investigation, with
  what remained uncertain stated, and with images we own or have cleared.
  The first candidate, and the paired "right and wrong" home page design that waits on it, is
  `copt-hill-case-study-plan.md`.
- Published results from PhotoCast's own checks (Sky Eval and the like) must be genuine and traceable. Each one has
  an entry in `website-evidence.md` giving its source, date and limits before it goes live. Keep the
  qualification next to the result: agreement with expected ratings on a fixed set of cases is not live forecast
  accuracy. Show the whole set, or say plainly that it is a selection. Prefer counts ("32 of 32") to
  percentages, and only once the count itself is confirmed. Charts are drawn from the recorded results, not
  approximated. Captures are cropped to remove controls and operational detail.

## Rules

1. **A product change is not a reason to rewrite established copy.** Change existing marketing
   copy only when it has become inaccurate, or when there is a clear editorial reason. When a
   feature changes, adjust the sentence that is now wrong; do not restructure the section around
   the new screen.
2. **Describe photographic benefits, not mechanics.** No lanes, window controls, URLs, refreshes,
   menus or button names on the home page. That detail belongs in the guide.
3. **No engineering or development language in public copy.** No "development build", "sample
   ratings", "test data", "fixture", "placeholder" or similar. Caption screenshots naturally, by
   what they show. Add "Example forecast." only where a screenshot shows an illustrative weather
   forecast (made-up ratings or conditions); not on screenshots of the astronomical calendar,
   known dates or other interface functionality. Never present a synthetic forecast as a real one.
   Track captures awaiting replacement in `landing-screenshots-to-replace.md`, not on the page.
4. **Personal stories stay as written.** The founder's story ("It started with one question about
   one sunrise."), the Hadrian's Wall field story and the Low Hauxley story ("It got me out of bed
   anyway.") are not shortened, merged or rewritten for consistency or brevity. Change one only with
   the owner's say-so. The Hadrian's Wall story lives in full on `field.html#hadrians-wall`; the home
   page shows a slide drawn from it, using its words.
   Entries in the "From the field" gallery (`field.html`) are real mornings, state the forecast as it
   was, and need not be successes.
5. **Every claim must be true of the shipped app.** Check entitlements against
   `reference/roles-and-gating.md` and the guide hub's Lite/Pro table before writing "Pro" or
   "free". Never describe a retired feature, and never call a live feature experimental or
   forthcoming. No claims of exclusivity ("only PhotoCast…").
6. **Differentiate Pro by what it adds for a photographer.** State the shared capability briefly,
   then say what Pro adds (for example: every plan rates coastal spots with the tide; Pro shows
   when each spot's preferred tide meets the light).
7. **The landing page is not an exhaustive feature inventory.** Prioritise the capabilities that
   offer the greatest photographic value. Group related features where appropriate and use the
   user guide for comprehensive feature comparisons. Adding a product feature does not
   automatically require adding another marketing bullet.
8. **Established names are fixed:** This week, Further ahead, Red Sky, Golden Hour, Ask PhotoCast,
   Your places, best bet, Lite, Pro. PhotoCast helps photographers choose *where to go*; it never
   claims to say where to stand or how to compose.

## Reference

- The October 2026 home page (`git show acf92d805:landing/index.html`) is the benchmark for tone.
- The pricing cards are pinned against the guide hub table by `frontend/src/test/landingPricing.test.js`:
  every bullet must map to the table rows it advertises, and every Pro-only row must be advertised
  by some Pro bullet. The number of bullets is not pinned.
