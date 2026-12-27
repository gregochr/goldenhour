### Fixed — the first screen no longer jumps while it loads

This week now holds its place until the cards are drawn: Further ahead and the footer wait below the fold instead of
being drawn and then pushed down, and Your places keeps the height it had last time until it has answered. Pressing
"Further ahead" before the cards are in goes there at once. The cards appear about when they did before (paired runs on
a throttled phone differed by 21 ms or less at the median). On the seeded test stack the layout shift on a warm load fell
from about 0.9 to just under 0.1 on a phone and from 0.6 to 0.02 on a desktop. A first desktop load, with no remembered
height, can still reach about 0.17 (from 0.5 to 0.7).
