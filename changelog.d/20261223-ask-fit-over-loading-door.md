### Fixed — an answer that arrived while the map was loading could be scrolled off the screen

On a slower computer or tablet, pressing a card to open the map while Ask was still answering could end on the wrong part
of the map: the side panel moved it back to the card's place, or the card's own zoom finished late and undid the answer's
framing. The map now stays on the answer's picks. The first view of the map after it loads is no longer animated when a
card opened it.

The same pull-back happened without Ask: with a place open, picking a region or area from Find or the Regions menu zoomed
in but stayed centred on the old place; so could "My area" when the open place lay outside it. The map now stays where
the press put it, including when you pick out a warning's places. Because the map stays put, the panel for the best
place can open while that place is outside the view.
