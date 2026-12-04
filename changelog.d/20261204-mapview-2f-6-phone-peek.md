### Refactor — MapView's phone peek sheet mounts from its own component

On the phone, the peek sheet (Ask, Windows, Tide and Layers sections) and its two chip-hidden hosts now mount from `MapPhonePeek.jsx` (code-quality plan, Phase 2f-6); the section state, the peek-press handlers and the Escape order stay in `MapView`. No visible change; desktop and tablet are untouched.
