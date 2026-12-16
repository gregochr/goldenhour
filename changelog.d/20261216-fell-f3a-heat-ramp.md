### Changed — Fell F3a, the dark heat ramp and the end of the map colour setting

- The map heat field, label chips, legend and the This week thumbnails now share one dark ramp: blue-grey up to 3 stars, warm amber above it, brightest at 5 stars. The land plate is `#1C2631` with a `#3A4A5C` coast, and the ember bloom is always on where a verdict allows it.
- The Map colours setting is gone, in the Settings dialog and end to end: `PUT /api/user/settings/map-colours`, its request type and `mapColourScale` in `GET /api/user/settings` are removed. The `map_colour_scale` column is kept (unmapped), to be dropped later. The guide pages that mentioned the setting are corrected.
- A place nobody has rated yet now draws a hollow ring on the map labels, and the legend's "not rated yet" key shows the same ring beside the hatch. It stays distinct from the Lite "outside your sub-regions" dot.
- The tide and big-seas topic colours on the canvas follow the new blues. The night-glow violet is unchanged: a lighter violet fails the colour-blind check against the frost-mist blue.
- Fixed: the installed-app (PWA) manifest `theme_color` and `background_color` were still the old warm `#181210`; both are now the dark page colour `#0E141B`, and a test pins them.
- Fixed: the controls-guard scan's arbitrary-colour regexes could backtrack super-linearly (SonarCloud S8786); they are linear now, with a long-input regression test.
- Low-star swatches (the filter dots, the region and window rows, the label chip square) gained a 1px rim of the edge colour, so 1 and 2 stars no longer vanish into the surface. The guide's colour key follows the app: its ramp bar and its tide swatch use the new colours.
