### Changed — Operations and Tailwind's named sizes onto the scale (UI controls U6)

Operations (Runs, Scheduler, Sky Eval, Locations, Regions, Travel Days, Tides, Users, Waitlist and the shared data
tables) now reads the same named type and radius scale as the rest of the app: its arbitrary pixel sizes became
`text-kicker`, `text-meta`, `text-row`, `text-ctl` and `text-read`, and its arbitrary corners became `rounded-badge` and
`rounded-ctl`. Sizes moved to the nearest step: 11.5 to 12.5 (+1 px), 15 to 14 (-1 px), 12 to 12.5, 10.5 to 11, 13.5 to 14 and 9.5 to 10. On the Runs strip the phase labels on a phone went from 9 to 10 px (long names such as Re-classify now end in an ellipsis, with the full phase name on hover), and the Runs Day summary's labels and sub-lines are 11 px on a phone.

Tailwind's own names are remapped onto the scale too, app-wide: `text-xs` is 12.5 px (was 12, same 16 px line height),
`rounded-md` and `rounded-lg` are 9 px (were 6 and 8), `rounded-xl` and `rounded-2xl` are 12 px (were 12 and 16, so the
bottom sheet's top corners are 12). That touches the sign-in and register pages, the settings modal and the other
screens that use those names, by half a pixel of text (12 to 12.5) and a pixel or two of corner. `text-sm`, `text-base`,
`rounded` and `rounded-sm` already sat on the scale.

The controls guard has no `U6:` entries left and gained a rule for `rounded-xs`; the colour swatches and bar tracks that
keep a 2 or 3 px corner are listed as drawn data marks.
