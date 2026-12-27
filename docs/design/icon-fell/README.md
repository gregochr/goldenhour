# PhotoCast icon in Fell — handoff

This replaces the old icon: a bone serif P on `#181210` with coral film-strip perforations. The new icon is a sun rising behind a fell, on the Fell night ground.

Contact sheet: `Icon in Fell.html`; screenshots are in `screens/`.

## Files: drop in as-is, same set in `frontend/public/` and `landing/`

| File | Size | Notes |
|---|---|---|
| `favicon.svg` | viewBox 0 0 512 512 | The hinted 32-grid drawing scaled ×16, so it renders crisp at 16 and 32. It has a rim. |
| `favicon.png` | 48×48 RGBA | Transparent rounded corners, with a rim. |
| `apple-touch-icon.png` | 180×180 RGB | Opaque square with no rounding (iOS masks it). |
| `pwa-192x192.png` | 192×192 RGB | purpose `any`. Opaque square; the OS rounds it. |
| `pwa-512x512.png` | 512×512 RGB | purpose `any`. |
| `pwa-maskable-512x512.png` | 512×512 RGB | purpose `maskable`. The mark sits inside the r=205 circle, with ground to the edges. |

Ignore `extra-favicon-16.png` and `extra-favicon-32.png`; they're reference renders for the contact sheet. Don't ship them.

Sources: `svg/` holds `favicon-16.svg` and `favicon-32.svg` (the hand-hinted drawings), `icon-any.svg`, `icon-square.svg` and `icon-maskable.svg`. The generator scripts (`final.py`, `png.js`, `sheet.py`) are not committed: they are design-time tooling that static analysis flags, and they live in the original handoff zip and on the docs branch (`claude/practical-gauss-2urlou`). All are flat paths, with no `<text>`, fonts or gradients.

## Decisions

**D1 Mark: B, "fell sunrise". Recommended over A (letter P) and C (P with a sun in the counter).**
- It says "light + landscape forecast" with no words: a sun on a ridge line.
- A is legible but generic; it says nothing about light.
- C is clever at 512, but at 16 px the sun becomes a 2 px dot. B's sun is the largest shape at every size.
- The ridge is a Lakeland silhouette: a long shoulder, a dip, then a steeper peak. It's not a generic "mountain" chevron, and it doesn't borrow any other brand's look.
- There is no letter, so no letter rule applies.

**D2 Colours: Fell tokens only.**
- The ground is `#0E141B` (Fell bg). It's the night the app is used in, and the darkest value we have, so the mark gets maximum contrast.
- The sun is `#F2A94B` (Fell accent). Amber is the one signal colour in Fell and means "worth going", so the icon carries the app's core meaning.
- The ridge is `#EDF2F7` (Fell ink).
- The ridge is filled below with the ground colour. That cuts the sun off cleanly and needs no mask or gradient.

**D3 Favicon rim: 1 px `#93A1B2` (Fell ink-3); 2 px on the 32 grid.**
- The ground alone vanishes on Chrome's dark tab bar (1.15:1 on `#202124`).
- On light bars the dark ground does the separating (18.5:1 on white). On dark bars the rim does (6.1:1 on `#202124`, 4.6:1 on the `#35363A` active tab).
- Every bar therefore has one edge at 3:1 or more, so **no prefers-color-scheme variant is needed**. One file is simpler, and Safari ignores media queries in favicons anyway.
- The rim isn't the `#64768B` edge token because that measured 2.59:1 on `#35363A`.

**D4 Home-screen icons have no rim.**
- The OS draws the edge, and a grey rim reads as a bezel.
- On light wallpaper the dark tile separates the icon (12–16:1). On dark wallpaper the amber and the ridge do (7–19:1).

**D5 Hinting.**
- The 16 px drawing is redrawn on the pixel grid: rim on the half-pixel, sun r=4, ridge stroke 1.5 px, round caps.
- The 32 px drawing is redrawn the same way, with a ridge stroke of 2.2 px.
- No line anywhere is under 1 px.
- `favicon.svg` is the 32-grid drawing, so every edge lands on whole pixels at both 16 and 32. The 512 drawing would blur at those sizes.

**D6 Shapes.**
- `any` icons are opaque squares: iOS and Android round them, and a pre-rounded square gets double-rounded on some launchers.
- The favicon is rounded (rx 7 on 32) because tabs show it as-is.
- In the maskable icon the mark is scaled to 0.72; its furthest point is about 182 px from the centre, inside r=205.

## Measured (WCAG luminance; 3:1 for graphics)

```
MARK ON GROUND #0E141B        sun 9.30   ridge 16.43
FAVICON EDGE         ground  rim   best
  white #FFFFFF       18.51  2.63  18.51
  #DEE1E6             14.12  2.01  14.12
  #202124              1.15  6.12   6.12
  #35363A (dark tab)   1.53  4.59   4.59
HOME SCREEN (no rim) ground  sun  ridge  best
  #EEF1F5             16.34  1.76  1.01  16.34
  #C9D3DE             12.21  1.31  1.35  12.21
  #232A35              1.28  7.26 12.82  12.82
  #000000              1.13 10.55 18.64  18.64
```

Where the ridge crosses the sun it is ink on amber (1.77:1). That edge is never relied on: the ridge always has the ground on its lower side.

## For Claude Code: what to change (checked against HEAD 9d54c25)

1. **Files.** Overwrite the six files in `frontend/public/` and `landing/` (same names, so no link changes).
   - Nothing else to delete: there's no `.ico`, mask-icon or extra icon file.
   - `public/logo.png` and `public/facebook-cover.png` are unreferenced (see v1-retirement-plan) and still carry the old look. Leave them, and tell Chris they'll need redoing if they're linked from outside.
2. **Manifest** (`frontend/vite.config.js`).
   - The entries, `theme_color` and `background_color` are already right; don't change them.
   - Rewrite the comment at lines 42–46. It describes the "film-spine P mark"; it should say "fell-sunrise mark; maskable variant scaled to 0.72 so it sits inside the r=205 safe circle".
3. **App `<head>`** (`frontend/index.html`) is already right. The only edit is adding `sizes="48x48"` to the PNG icon link.
4. **Landing `<head>`.**
   - `theme-color` is still the old `#181210` in `landing/index.html` and 13 guide pages: ask-photocast, finding-places, further-ahead, getting-started, index, this-week, reading-the-forecast, night-sky, weather-warnings, settings, planning, your-places and map.
   - The Fell site follows the OS scheme, so replace each with two tags:
     `<meta name="theme-color" content="#0E141B" media="(prefers-color-scheme: dark)">`
     `<meta name="theme-color" content="#F2F5F8" media="(prefers-color-scheme: light)">`
   - Leave pages that have no theme-color as they are.
   - The `#181210` uses in `photocast.css` and `guide.css` belong to the website-in-Fell bundle, not this one.
   - Add `sizes="48x48"` to each landing PNG icon link too.
5. **Tests.**
   - `tokenContrast.test.js` already asserts theme `#0E141B` and no `#181210` in the config; keep it.
   - Add one test: every landing and guide HTML containing `theme-color` has no `#181210`.
   - Add one test: `favicon.svg` has no `<text>` and no `<image>`.
6. **User guide.** No guide page shows the icon or explains installing to a home screen, so there's no screenshot to retake. Every guide page picks up the new favicon via its existing `<link>`.
7. **Landing page.** The mast is a wordmark, not the icon, so the screenshots don't change. Only the tab favicon and the mobile browser chrome colour (theme-color) change.
8. **Not in scope, flagged.** The eight backend email templates still use `#181210` as their ground. They don't contain the icon, so they're left for a separate Fell pass on emails.
