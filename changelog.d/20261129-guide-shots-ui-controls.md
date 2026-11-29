### Docs — the guide's screenshots show the app as it is now

Every screenshot in the user guide, and the Further ahead picture on the home page, was retaken from a local build after the
UI controls series (closes, chevrons and carets, `›` marks, buttons in place of action pills, the radius and type scales). The
shots that need content the seeded fixture lacks (hot topics, a tide curve, an aurora alert, a quiet day, a watched date, a
five-day tide run) are taken with that content added in the browser, so their ratings are illustrative. The annotated figures
were re-pinned to the new layout, and a few alt texts and key lines changed only where the new picture made a word untrue.
`frontend/scripts/guide-shots/capture.mjs` now retakes them all in one run; `landing/README.md` says how.
