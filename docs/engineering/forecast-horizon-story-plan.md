# Why the forecast stops at three days: the website story

**Status: approved in outline by the owner 2026-12-31 ("FAQ and full story"), after seeing the draft and graph.**
Short answer in the FAQ, graph and fuller story on Behind the forecast. No app change; the horizon stays as it is.

**Amendment, 2027-01-01 (owner).** Three changes to the page. The dashed "A different day's forecast, same month: 42"
line has gone from both drawings, along with its sentence in the caption and in each drawing's description: it needed
explaining and added little. The closing note on the sample (127 archived forecasts, the dates, no January to March, the
recorded weather being partly an estimate) has gone too. The paragraph introducing the comparison now says it covers "20
viewpoints across northern England". The figure of 42.0 and the sample facts stay on record, here and in
`website-evidence.md`. What follows describes the page as first built.

## 1. Numbers

Average absolute difference in low cloud, forecast against ERA5, at the event hour, over the 20 viewpoints and both
events of the 127 archived runs in `early-look-check-plan.md`. Exploratory: worked out after that check, not part of its
pass mark. Days 0 to 6: 25.5, 25.7, 24.4, 24.9, 29.3, 30.8, 33.6. A forecast for another day in the same month: 42.0.
Step from day 3 to 4: +4.4 (95% +1.8 to +6.7); steps within days 0 to 3 all straddle zero.

These came from a throwaway script. Before publication they come from `scripts/measurements/early-look/leads.py`
(tested, reads the same cache), and its output is committed under `docs/engineering/evidence/forecast-by-day-2026-12-31/`.
The chart is drawn from that file and a frontend test pins the page to it. If the numbers differ, stop and report.

## 2. FAQ (`faq.html`, "How far ahead can I see forecasts?")

Wording revised 2026-12-31 after the owner had Codex review it. Replace the second paragraph ("Forecasts become more
reliable...") with:

> Why not rate more days? Low cloud is often what makes or breaks a sunrise or sunset. I compared nearly nine months of
> low-cloud forecasts with the recorded weather, and the average gap was noticeably wider at four days ahead
> than at three. That checks the weather forecast, not PhotoCast's ratings. [See the graph and the full
> story](how-its-built.html#how-far-ahead).
>
> A forecast can still change as the day gets closer, so check again the evening before.

First and last paragraphs stay as they are.

## 3. Behind the forecast (`how-its-built.html`), new block `id="how-far-ahead"` after "When a forecast gets it wrong"

**Heading:** Could PhotoCast look further ahead?

> Knowing that it might be dry later in the week is useful. For sunrise or sunset photography, I also want to know
> where the low cloud is likely to be as the sun meets the horizon. A small shift in that cloud can be the
> difference between a sky full of colour and a grey one.
>
> I wanted to know whether PhotoCast could offer something useful by looking further ahead. I'd expected longer-range
> forecasts to be less accurate, so I tested a potential new feature that kept things simple: one word for each sunrise
> and sunset four to six days ahead, rather than a detailed forecast. It would say promising, unclear or poor.
>
> What I hadn't expected was that even a single word would be wrong most of the time. By the final forecast on the day, only
> 309 of 762 hints still held. Of the 308 that originally said "promising", just 89 held. That fell short of the
> standard I'd set beforehand, so I decided not to build the feature.
>
> Then I compared nearly nine months of low-cloud forecasts at sunrise and sunset with the recorded weather, pieced
> together afterwards from observations and a weather model. The average gap was similar from today to three days
> ahead. At four days ahead it was wider, and at six days ahead wider still. This checks only the low-cloud forecast,
> not PhotoCast's ratings. Low cloud is just one of the many pieces of weather data PhotoCast uses to produce a rating.

[graph]

> I want PhotoCast to make the most of the weather information available, without suggesting more certainty than the
> forecast can offer. It continues to rate today and tomorrow, and the two days after that when the weather is settled
> enough. Beyond that, Further ahead lists what can be known in advance, such as notable tides, meteor showers and eclipses.

> No weather forecast will ever be right every time. I keep looking for other sources of forecast data that could help make
> PhotoCast's forecasts better.

Note (`ev-note`): Based on 127 archived forecasts, taken every second day, for 20 viewpoints across northern England, from
2 April to 24 December 2026. It covers sunrise and sunset, but not January to March. The recorded weather is partly an
estimate too, so not all of the gap is necessarily a mistake in the forecast.

Graph caption: written with the graph (§5). It must say the numbers are average gaps in low cloud in percentage points.

**Not taken from the review:** the heading "Looking further ahead" (too close to the product name Further ahead), and
"PhotoCast lets you see how the forecast has changed" in the guide's Confidence section (that is a Pro feature with its own
section; this sentence introduces how lower confidence is drawn, for everyone).

## 4. Lines that no longer fit the evidence

The home page ("generally most reliable for the following morning or evening") and the guide (reading-the-forecast) say
nearer is more reliable. Low cloud shows no such difference inside
three days, though forecasts do keep changing: against the forecast on the day, the gap grows from 21 points a day ahead
to 29 at three. Replace only the sentence that no longer fits:

- `index.html`, "How far ahead": "Forecasts are generally most reliable for the following morning or evening." becomes
  "The earlier you look, the more a forecast can change before the day."
- `guide/reading-the-forecast.html#confidence`: "Forecasts are more reliable closer to the event, so tomorrow is usually a
  better guide than three days away." becomes "The further ahead a forecast is, the more time it has to change."

Added after the review found two more:

- `index.html`, "How accurate are the forecasts?": "Forecasts are generally more reliable closer to the event, particularly
  for the following morning or evening." and the "But the weather
  can always surprise us" after it become "A forecast can still change as sunrise or sunset gets closer, and the weather can
  always surprise us"; the rest of that sentence stays.
- `guide/getting-started.html`: "Forecasts are refreshed three times a day, and they're more reliable closer to the event."
  becomes "Forecasts are refreshed three times a day, and they can still change as the event gets closer."

## 5. Graph

Claude Design's path (`docs/design/forecast-horizon/handoff/path-*.svg`, received 2026-12-31), built as inline SVG with
the page's own colour tokens, one wide and one phone drawing. Heights checked: every point is value x 150/42 above the
zero line (wide). Changes from the handoff:

- The photographer stands on the solid path between two and three days ahead, not on the dotted, unrated part.
- The gridlines no longer run through the numbers.
- "Guessing from another day that month: 42" becomes "A different day's forecast, same month: 42".
- The title says what the graph shows, not that the forecast stops at three days.

Heading inside the graph (the owner asked what the handoff's one meant): "How far the low-cloud forecast was from the
recorded weather, on average". On the phone it breaks after "forecast was".

Caption: "A gap of 25 could mean 60% low cloud was forecast, but the recorded weather shows 35%. Lower is better. The dashed
line is the gap when I used the forecast for a different day in the same month. The dotted path is further ahead than
PhotoCast rates. The photographer is only there for illustration."

**"Recorded weather", not "reconstruction"** (owner, 2026-12-31): plainer for photographers. This section says once how it
is put together, and never calls it observations or what actually happened. The page's older sections keep "reconstruction".
