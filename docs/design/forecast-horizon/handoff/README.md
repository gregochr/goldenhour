*Only the chosen path drawings and the two previews are kept here; the band drawings and single PNGs were not.*

# Behind the forecast: why the forecast stops at three days

Two ideas, each wide (660 px) and phone (335 px), dark and light. Inline-ready SVG (no script, no raster) plus a PNG of each at 2x.

- path-*.svg: idea A, the path (recommended).
- band-*.svg: idea D, the band (alternative).

Both use the exact data: 25.5, 25.7, 24.4, 24.9, 29.3, 30.8, 33.6 and 42.0, printed as 26, 26, 24, 25, 29, 31, 34 and 42.
The scale starts at zero, and every value sits at its true height. The path's curve is a monotone cubic through each value, so it can't overshoot and show a value that isn't in the data.

Inline use: paste the SVG into the page. Text uses `Figtree, system-ui, sans-serif`, so it takes the page's Figtree. Each SVG has a title and a description (role="img"), which give screen readers the full data. Pattern ids differ per file, so dark and light can sit on the same page.

Show one theme at a time, e.g. with `prefers-color-scheme` or the site's theme class:

    <div class="chart-dark"><!-- path-wide-dark.svg --></div>
    <div class="chart-light"><!-- path-wide-light.svg --></div>

and use the phone versions below about 600 px.
