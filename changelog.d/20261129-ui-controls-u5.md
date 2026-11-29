### Changed — component type and radius onto the scale (UI controls U5)

The type and radius scale is now named in Tailwind: `text-kicker` (10 px), `text-meta` (11), `text-row` (12.5), `text-ctl` (13),
`text-read` (14), `text-title` (16), and `rounded-badge` (4), `rounded-ctl` (9), `rounded-panel` (12). Every component outside
Operations that wrote its own pixel size now uses them, so the masthead status pill, the warning chips and panels, the Ask
warnings, the best-bet note, the Pro tag and pill, the spot cards, the score bars, the info popover and the sign-in
pages read the same six sizes as the stylesheets (10.5, 11.5, 12 and 13.5 px labels moved by up to half a pixel).
The few inline `fontSize` and `borderRadius` styles outside Operations (the status pill, spot cards, score bars,
info popover, Pro pill, provisional mark and the map's and sheet's small notes) are Tailwind classes. In the stylesheets
the last 12 px and 15 px sizes moved to 12.5 and 14 px, and most of the 9 px labels that are not uppercase mono badges are now
10 px; the 9 px uppercase mono badges, the map attribution, the Coming up range pills and the spread histogram counts (fixed-fit columns) keep 9 px; the map card's sub-line is 10 px on one ellipsised line.

The controls guard gains four rules (arbitrary `text-[Npx]` under 18 px, arbitrary `rounded-[Npx]`, literal inline
`fontSize` and `borderRadius`, and off-scale stylesheet font sizes), plus a list of every 9 px stylesheet size with its reason. Operations is not converted yet: its `text-[Npx]` and
`rounded-[Npx]` sites are listed in the guard's allowlist as phase U6, together with remapping Tailwind's own `text-xs`
and `rounded-md`/`lg`/`xl` onto the scale.
