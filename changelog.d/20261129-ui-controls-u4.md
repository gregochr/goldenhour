### Changed — radius, height and type tokens; one action button (UI controls U4)

Every stylesheet corner radius now comes from four values (4 px badges, 9 px controls, 12 px panels, pills and circles for chips,
filters, toggles and status), and every stylesheet font size from six sizes (10, 11, 12.5, 13, 14 and 16 px, plus Newsreader
display). Nothing renders below 9 px any more: the 7 to 8.5 px labels in the heat strip, tide strip, timeline,
Coming up and aurora rows are 10 px (9 px for the small uppercase badges). Drawn data marks (swatches, the spread
bars, the timeline ticks, the aurora bar) keep their own 1 to 3 px rounding.

Action pills are now buttons: the map card's "Zoom to it" and "Show in This week", the place panel's two actions, the
region panel's actions and the "change sub-region" button share one `.wf-btn` (secondary, with primary and quiet
variants), 34 px tall on a laptop and 44 px on a phone. The Operations and settings `btn-primary` and `btn-secondary`
read the same tokens. A handful of controls that had their own 30 to 34 px height (window stepper, layer toggle,
Operations back, the quiet-days fold) take the shared control height.

The controls guard is now strict: every remaining radius exception is a drawn data mark with a stated reason.

JSX Tailwind arbitrary values (`rounded-[Npx]`, `text-[Npx]`) are not yet on the scale; only `text-[Npx]` under 9 px is guarded.
