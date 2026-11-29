### Changed — one close control everywhere; the phone Ask peek's ✕ only closes (UI controls U2)

Every close in the app is now the same drawn ✕ (`CloseButton`), last in its header and named for what it closes
("Close the map", "Close Tynemouth", "Close Ask", "Close the guide"); banners, notes and toasts use its smaller
size and say "Dismiss ...". The text "Close" and "Close · Esc" buttons are gone: the location, area and spot
sheets, the Best bet panel, the Sky Eval check and the chunk-error overlay take the ✕, and three confirmation
dialogs that only acknowledged something now say "Done". The bottom sheet's ✕ is restyled the same and its scrim is
no longer a focusable "Close" button (Escape and the ✕ remain). Run progress keeps a labelled "Dismiss run
progress" button, since it clears a finished run rather than closing a surface.

The phone Map's Ask peek ✕ used to mean "New conversation" once an answer had settled, so closing could bin an
answer. It now only closes, and the answer folds into the minimised line as it does for Escape; "New conversation"
sits under the answer, as in the Ask sheet and dock. A dismissed note, banner, toast or hint now sends focus to a
nearby stable control instead of the page. The fourteen bespoke close classes are deleted.
