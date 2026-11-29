### Changed — one set of control primitives and a guard that keeps them (UI controls U1)

The first phase of the UI controls standard (`docs/engineering/ui-controls-plan.md`) adds the shared pieces the
next phases migrate onto: `CloseButton` (a drawn ✕ with a `Close <surface>` or `Dismiss <what>` name),
`Chevron` and `Caret`, the radius, height and type tokens, and a compact size for `GuideLink`. Nothing else
on screen changes except Ask's two hand-drawn `?` buttons, which become the same `GuideLink` as every other
help door. A new test, `controlsStandard.test.js`, scans the source for the old close and disclosure glyphs,
text close buttons, sub-9 px type and off-token radii against an allowlist that must match exactly, so the list
shrinks as each phase lands. `screen-spec.md` §3 gains a "Controls" section.
