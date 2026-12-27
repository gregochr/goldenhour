# Design brief: places the tide cuts off

For Claude Design. PhotoCast rates sunrises and sunsets out of 5 at photography locations, and tells people when to leave
home. Please design one short safety line and where it appears.

Design at **390 × 844 first**, then 320 × 568, then a 384px-wide panel on desktop. Light and dark. The attached `today-*`
pictures show the screens as they are now. The place names and write-ups in them are test data.

## Why

Holy Island is reached by a road the sea covers twice a day. Today PhotoCast can say "Leave by 06:13" for a sunrise there
while that road is under water. Someone can also drive over for sunset without trouble and be stranded afterwards.

PhotoCast does not know the crossing times, and will not guess them. So the line says two things: **this place has a tidal
crossing**, and **check the official times, there and back**. It never says whether the road is open.

## Two kinds of place

| | Places | What changes |
|---|---|---|
| **You must cross to get there** | Lindisfarne Castle, Holy Island Harbour, Lindisfarne Priory, Emmanuel Head | The line. "Leave by" goes, because the tide decides when you go. The button says **Directions**, with the drive time under it. No arrival time anywhere |
| **Good without crossing** | Holy Island Causeway, St Mary's Lighthouse | The line. "Leave by" stays |

The line is the same whatever the tide is doing, and everybody sees it: Lite, Pro and Admin.

## Words to start from

You may make these shorter. **Shorter is better on a phone**, as long as each still says both directions and that PhotoCast
hasn't checked.

- Holy Island: **"The tide covers the road to Holy Island.** Before you set off, check the official crossing times for getting
  there and for getting back. PhotoCast does not check them."
- Holy Island Causeway: **"The tide covers this road.** Before you go out onto it, check the official crossing times for both
  directions. PhotoCast does not check them."
- St Mary's: **"The tide covers the causeway to the lighthouse.** If you plan to walk across, check the official crossing
  times for getting there and for getting back. PhotoCast does not check them."
- The link: "Holy Island crossing times ↗" or "St Mary's crossing times ↗".
- Short label for cards and lists: "Tidal causeway".

**Never write** "safe to cross", "open", "closed", "you have until", "should be clear", or any time.

## Where it appears

### 1. The place card (the most important, and the tightest)

The line sits **directly above the button row** ("Leave by" or "Directions", with "＋ Plan" beside it), so it is read before
the button is pressed. At 390 × 844 the line, its link and both buttons must be on screen **without scrolling**.

The card is already full (pictures 1 to 3). At 320 the stars are already at the edge of the first view, before any line is
added. Please decide what gives way, and draw it. These must stay: the name, the row of sunrises and sunsets, the stars,
any weather warning, and both buttons. "More about this place" is one candidate: the handle at the top does the same job.

Draw the hardest case as well as the tidy one: Holy Island, with a Met Office warning, a hot topic and a long forecast line.

### 2. The full view, and the desktop panel

The same line, in the same place above the buttons, once only. For an admin the card's last block is "Getting there", with a
small signpost to it above the buttons. Show the panel with all of them: block, signpost, line, buttons.

### 3. The plan page (picture 6)

People open this half asleep before a shoot, and press its amber button.

- **Each flagged place's card:** "Tidal causeway". Where a place must be crossed to, "Leave by 06:10" becomes "Sunrise 08:21".
- **Above the directions buttons:** the full line and its link, once per crossing. Two places on Holy Island need one line.
  Holy Island and St Mary's together need two.
- With one place, the line and the amber button must fit without scrolling at 390.

### 4. A card on This week (picture 7)

When the best place on a card is one you must cross to: **"Tidal causeway"**, one short line under its name. Cards are only
161px wide on a phone, and 126px at 320, so it must stay on one line. It must not look like a weather warning or a hot topic.

### 5. The map's lists

In the spot list and the region panel, "Tidal causeway" stands where "leave 06:13" would be. No extra height.

### 6. Ask (picture 8)

- A suggested place: "Tidal causeway: check the crossing times, there and back." after the reason.
- In "Plan this": for a place you must cross to, the "Leave home" box says "Check crossing times first". It has four boxes,
  two by two.
- When somebody asks about crossing times, PhotoCast declines as it does today, then offers the two links.

## Rules to keep

- Plain, calm English. No exclamation marks and no alarm.
- **No warning colours, no warning icon, no chip.** Those belong to official weather warnings, which can be on the same card.
  The two must not be mistaken for each other. Weight, position and wording carry this one.
- Amber stays for the one main button on a screen.
- The line never changes the stars, the order, or what PhotoCast calls best.
- Nothing may look like an all-clear: no tick, no green, no "checked".
- Tap targets at least 44px on a phone. Text must survive 200% size. The link opens a new tab and says so to a screen reader.
- Past sunrises and sunsets don't show the line: there is no trip to make.
- A place may be added later that has no official times page. Show the line without a link once.

## Please send back

1. The place card's first view at 390 and 320: a place you must cross to, a place you needn't, and the hardest case. Light
   and dark.
2. The full view at 390, and the desktop panel with "Getting there".
3. The plan page: one flagged place; and three places, two of them on Holy Island.
4. A This week card with the label beside one without it, at 390 and 320.
5. The map's list, a suggested place in Ask, "Plan this", and the declined answer with its links.
6. A written spec: sizes, exact final wording, what gives way at 320, and anything you were unsure about.
