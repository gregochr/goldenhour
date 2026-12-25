### Changed — the Model Config screen is split into smaller pieces

No change to what the screen shows or saves. The tabs, cards, notes and cost table are now components in
`components/modelSelection/`, the copy and money formatting are in `modelConfig.js` there, and loading and saving are in
`hooks/useModelConfig.js`.
