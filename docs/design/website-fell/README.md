# The public website in Fell

**What this is:** the home page, FAQ and user guide brought into the Fell look, as a visual change only.
**Not one word of copy changes.** The proof: the restyle touches three files, `photocast.css`, `home.css` and
`guide/guide.css`. Every HTML file is byte-for-byte identical to `main` (checked with `diff -rq`). The one
markup change still needed, the Google Fonts `<link>`, is a URL, not copy (step 3 below).

**Files**
- `css/`: the three restyled stylesheets, a working reference implementation. The mockups are the real
  pages rendered with them.
- `fellify.py`: the transform that produced them from today's CSS, so every change can be reviewed.
- `screens/old/`: today's site.
- `screens/dark/` and `screens/light/`: the restyle, each template at 1440 and 390 px.
- `Website in Fell.html`: the same screenshots side by side.
- `tokens.md`: the old-to-new token table with measured contrast.
- `DECISIONS.md`: what Chris should confirm.

## 1. Type: Figtree all the way down

The site is the app's front door, so it reads like the app. Figtree is used everywhere, with no display face:
- **Wordmark:** Figtree 800, as in the app.
- **The hero's one italic tagline:** Figtree italic 500. The footer line keeps its italic too.
- **Headings:** Figtree 800 with tight tracking.

A second face would bring back the "serif display plus mono labels" look that Fell retired, and Fell's
D1 already turned one down for the app.

**Mono eyebrows, labels and table heads** become Figtree 600 in sentence case, at 13–14 px in ink-2 with
tabular figures. The source text was already sentence case, and only CSS was shouting it, so no copy
changes. Every `text-transform: uppercase` and every tracked-caps `letter-spacing` is gone.

| Role | Desktop (1440) | Phone (390) | Weight / tracking |
|---|---|---|---|
| Hero h1 | 72 / 1.0 | 46 / 1.0 | 800, −0.035em |
| Hero tagline (italic) | 25 / 1.35 | 20 / 1.35 | 500 italic, −0.01em |
| Page h1 (`.phead`) | 56 / 1.1 | 36 / 1.1 | 800, −0.025em |
| Section h2 (`.shead`) | 46 / 1.1 | 30 / 1.1 | 800, −0.03em |
| Doc / guide h2 | 26–28 | 26–28 | 800, −0.025em |
| h3 (feature, step, FAQ) | 21–23 | 20–21 | 700, −0.015em |
| Body | 16.5 / 1.6 | 16.5 / 1.6 | 400 |
| Lede | 17–19 | 17 | 400 |
| Small (captions, table cells) | 14 | 14 | 400–500 |
| Label (was mono eyebrow / table head) | 13–14 | 13–14 | 600, 0, tabular |
| Wordmark / kicker | 26 / 13 | 21 / 12.5 | 800 / 600 |

## 2. Colour: Fell tokens, named by role

Every site token maps onto the app's Fell token of the same role (full table, with contrast, in `tokens.md`):

| Old | New |
|---|---|
| `ground` | `bg` |
| `ground-2` | `panel` (new, between bg and surface) |
| `card` | `surface` |
| `card-2` | `chip` |
| `ink-soft` / `ink-dim` | `ink-2` / `ink-3`, now opaque |
| `rule` / `rule-2` | `line` / `line-2` |
| `brand` / `bone` | `on` |

**A fix that comes with the change:** today's `ink-dim` (42% bone) measures **3.55:1** on the ground, which
fails AA. It carries the screenshot captions and the guide's quiet labels. Its replacement, `ink-3`, is
7.0:1 in dark and 5.1:1 in light.

- **Coral lockup:** retired. The film-perforation spine goes with it. "Field guide to light" stays as copy,
  in ink-2 beneath the wordmark.
- **Bone pill buttons:**
  - Primary takes the app's `on` control: ink fill, bg-coloured text (16.4:1), 12 px radius, 44 px tall.
  - Secondary (`.btn.ghost`) is a chip-filled button with ink text and no outline.
  - Neither is amber: a call to action is not "worth going".
- **Go / maybe / poor** (the guide's example chips, retired in the app):
  - **Worth it:** the one warm chip, verdict-5 text on an amber wash.
  - **Maybe:** neutral, on chip.
  - **Poor:** neutral ink-2 on the app's stand-down hatch, with no red. The words already carry the meaning,
    so the three are told apart without colour.
- **Pro pill:** exactly the app's: chip fill, ink-2 text, 6 px radius. Not warm.
- **Warnings** (`callout.warn` on the legal pages): `danger`, never the verdict red they borrowed before.
- **Warmth** appears in one place: the "Worth it" chip, plus the heat ramp the guide already draws.

## 3. Light and dark: follow the visitor's system setting

Yes. The tokens have a light set under `@media (prefers-color-scheme: light)`, with no toggle, because
that would need JavaScript. Dark stays the default when the browser states no preference, matching the app's
first impression.

The app's screenshots are dark captures. In light they sit on a white plate with a hairline and a dark
backing, so they read as "a screen inside a page" rather than holes in it. Both themes are drawn for every
template.

## 4. The templates (screenshots in `screens/`, gallery in `Website in Fell.html`)

| Template | Captured as |
|---|---|
| Home hero | `home-hero` |
| Feature section with phone screenshots | `home-plan`, `home-features` |
| Field story with the owner's photographs | `home-field` |
| Pricing | `home-pricing` |
| FAQ | `home-faq`, `faq-head`, `faq-doc` |
| Story | `home-story` |
| Guide page (contents list, steps, screenshot with caption) | `guide-page` |
| Lite/Pro table | `guide-table` |
| Verdict chips | `guide-verdicts` |
| Footer | `footer` |

Each is at 1440 and 390, in dark and light, alongside today's for comparison.

The owner's photographs are untouched: same files, same crop. Only their plate changes, from a
brown-bordered panel to Fell's surface step.

## 5. Screenshots on the page

- **No device frame.** The app's own chrome is in every capture already.
- **Plate:** the surface step, 18 px radius, 12 px padding; a soft shadow in light, none in dark.
- **Image:** 10–12 px radius, a 1 px `line` hairline, and a `#0E141B` backing so a capture's corners never
  show the page through them.

Today's warm Kodachrome captures and future Fell captures will sit in the same frame, so they can be swapped
one at a time. **Recommendation:** retake in dark, the app's default. Dark captures read well on both themes
of the site.

## Accessibility (measured)

- **Text:** every text pair is ≥ 4.5:1 in both themes (the lowest is ink-3 on chip in light, 4.64).
- **Focus:** a 3 px ring with a 2 px offset everywhere: `#8DB4FF` (≥ 7.0:1) in dark, `#2A64D6`
  (≥ 4.46:1) in light.
- **Motion:** no new motion. The guarded smooth scroll is unchanged.
- **Narrow screens:** at 320 px the guide's contents chips wrap with no horizontal scroll (page width
  320, widest chip edge 288).

## To build it (for Claude Code)

1. Copy `css/` over `landing/` (`photocast.css`, `home.css`, `guide/guide.css`). Review the diff against
   `fellify.py`.
2. Delete the retired tokens' comments and anything still naming Newsreader, Plex, Kodachrome, bone, coral
   or the spine.
3. In every HTML `<head>`, swap the Google Fonts URL for
   `https://fonts.googleapis.com/css2?family=Figtree:ital,wght@0,400..800;1,400..600&display=swap` (or
   self-host). This is markup only; the CSP's font-src is unchanged.
4. Update `frontend/src/test/landingTypography.test.js`: Figtree only, no mono, no uppercase.
5. Regenerate nothing else. The screenshots are retaken later, in dark.
6. Follow the site's editorial guide: no copy edits ride along.
