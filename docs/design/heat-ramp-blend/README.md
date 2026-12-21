# Heat ramp blend (owner decision, 2026-12-21)

The heat ramp keeps Fell's cool blue-greys (1 to 2.8 stars) and takes saturated warm stops from the pre-Fell temperature ramp
for 3 stars and up. The decision, the stops and the measurements are in `docs/engineering/fell-restyle-plan.md`, Owner
decisions, D3.

- `PROMPT.md`: the handoff that specified the change (every hex, the measured results, what is and is not in scope).
- `comparison.html` and `comparison-1280.png`: the before and blend ramps side by side in both themes, painted with the
  repo's own `heatFieldKernel.paint`.
- `thumbnails-old-now-blend.png`: the This week thumbnails under the pre-Fell ramp, the ramp before this change and the blend.

`screenshots/` holds before (left, main at 835694de3) and after (right) pairs of the guide's capture scenes, in both themes
(`<shot>-dark.webp`, `<shot>-light.webp`), taken with `frontend/scripts/guide-shots` against the seeded local backend. The
light ones used a temporary, uncommitted light-theme edit to `session.mjs` (the script captures dark only).
