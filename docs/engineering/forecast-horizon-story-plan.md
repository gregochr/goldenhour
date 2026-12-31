# Why the forecast stops at three days: the website story

**Status: approved in outline by the owner 2026-12-31 ("FAQ and full story"), after seeing the draft and graph.**
Short answer in the FAQ, graph and fuller story on Behind the forecast. No app change; the horizon stays as it is.

## 1. Numbers

Average absolute difference in low cloud, forecast against ERA5, at the event hour, over the 20 viewpoints and both
events of the 127 archived runs in `early-look-check-plan.md`. Exploratory: worked out after that check, not part of its
pass mark. Days 0 to 6: 25.5, 25.7, 24.4, 24.9, 29.3, 30.8, 33.6. A forecast for another day in the same month: 42.0.
Step from day 3 to 4: +4.4 (95% +1.8 to +6.7); steps within days 0 to 3 all straddle zero.

These came from a throwaway script. Before publication they come from `scripts/measurements/early-look/leads.py`
(tested, reads the same cache), and its output is committed under `docs/engineering/evidence/forecast-by-day-2026-12-31/`.
The chart is drawn from that file and a frontend test pins the page to it. If the numbers differ, stop and report.

## 2. FAQ (`faq.html`, "How far ahead can I see forecasts?")

Replace the second paragraph ("Forecasts become more reliable...") with:

> Why stop there? Because low cloud gets harder to forecast after that, and low cloud is often what makes or breaks a
> sunrise or sunset. I compared nine months of past forecasts with what the weather went on to do, and day four is where
> the gap starts to widen. [See the graph and the full story](how-its-built.html#how-far-ahead).
>
> A forecast can still change as the day gets closer, so check again the evening before.

First and last paragraphs stay as they are.

## 3. Behind the forecast (`how-its-built.html`), new block `id="how-far-ahead"` after "When a forecast gets it wrong"

**Heading:** Why the forecast stops at three days

> A weather forecast can tell you a week ahead that Thursday looks dry. A photographer needs something harder: where the
> low cloud will be at the moment the sun meets the horizon. A small shift in that cloud can be the difference between a
> sky full of colour and a grey one.
>
> I wanted to know whether PhotoCast could look further ahead. So I took nine months of past forecasts and compared their
> low cloud at sunrise and sunset with a reconstruction of what the weather did. Up to three days ahead, the gap between
> the two stayed about the same. On day four it widened, and by day six it was wider still.

[graph]

Caption: Taller cloud means a bigger gap: the average difference in low cloud, in percentage points. The sun is only there
for illustration.

> There's a gap even on the day itself. The reconstruction is an estimate too, and it describes a wider area than a single
> viewpoint, so some of the difference is between the two pictures rather than a mistake in the forecast.
>
> I also tried a simple hint for days four to six: promising, unclear or grim. It said promising 308 times. When the day
> came, the latest forecast still looked promising for only 89 of them. That isn't enough to plan a morning around, so I
> left it out.
>
> So PhotoCast always rates today and tomorrow, and the two days after that when the weather is settled enough. Beyond
> that, Further ahead lists what can be known in advance, such as big tides, meteor showers and eclipses.

Note (`ev-note`): Based on 127 past forecasts for 20 viewpoints across northern England, April to December 2026, so it
doesn't cover January to March. It checks the weather forecast PhotoCast starts from. It isn't a measure of how accurate
PhotoCast's ratings are.

## 4. Lines that no longer fit the evidence

The home page ("generally most reliable for the following morning or evening") and the guide (reading-the-forecast) say
nearer is more reliable. Low cloud shows no such difference inside
three days, though forecasts do keep changing: against the forecast on the day, the gap grows from 21 points a day ahead
to 29 at three. Replace only the sentence that no longer fits:

- `index.html`, "How far ahead": "Forecasts are generally most reliable for the following morning or evening." becomes
  "The further ahead a forecast is, the more time it has to change."
- `guide/reading-the-forecast.html#confidence`: "Forecasts are more reliable closer to the event, so tomorrow is usually a
  better guide than three days away." becomes "The further ahead a forecast is, the more time it has to change."

## 5. Graph

Pictorial, as the owner saw it: seven cloud banks whose height is the value on a zero-based scale, numbers inside, dashed
line at 42, a divider after day 3, "What PhotoCast rates" and "Not rated". Inline SVG with title and desc like the existing
`ev-chart`, tokens only, dark and light, no warm colour (warm means "worth going"). Legible at 375px.
