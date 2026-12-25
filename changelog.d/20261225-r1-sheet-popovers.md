### Changed — the shared sheet, tooltip and Pro door are smaller

`BottomSheet`, `InfoTip` and the Pro upsell door (`ProUpsellDoor`) were cut into smaller functions in the
same files: the sheet's Escape, sizing and scroller; the tooltip's open state and position; the door's two
effects, its unmount hand-off and its popover. Nothing is drawn, announced or behaves differently. New tests
pin what the cuts could have lost (the sheet stays one node, the listeners come off again, focus on unmount).
