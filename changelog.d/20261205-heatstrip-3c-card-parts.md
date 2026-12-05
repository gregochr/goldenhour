### Refactor — the heat strip's card cell is split into parts

The heat strip's card cell now reads a plain view model (`utils/heatCardView.js`: the tint, Ask rank, not-scored words, accessible name and class list) and draws its self-contained blocks (top row, thumbnail labels, verdict row, sky row, Best row, topic chips, pick legend) from small components under `components/heatstrip/`. Nothing visible changes.
