package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * Region-level rollup in the daily briefing.
 *
 * @param regionName                   display name of the geographic region
 * @param verdict                      rolled-up verdict across all slots in this region
 * @param summary                      one-line human-readable summary of conditions
 * @param tideHighlights               count-based tide summaries (e.g. "Spring Tide at 3 coastal spots")
 * @param slots                        individual location assessments within this region
 * @param regionTemperatureCelsius     representative temperature for the region in °C (nullable)
 * @param regionApparentTemperatureCelsius feels-like temperature for the region in °C (nullable)
 * @param regionWindSpeedMs            representative wind speed in m/s (nullable)
 * @param regionWeatherCode            WMO weather code for the region (nullable)
 * @param glossHeadline               Claude-generated short headline (~7 words, nullable, GO/MARGINAL only)
 * @param glossDetail                 Claude-generated 2-3 sentence explanation (nullable, GO/MARGINAL only)
 * @param displayVerdict              unified colour/label signal for the region, derived from the
 *                                    mean Claude rating across its <em>voting</em> slots
 *                                    ({@link BriefingSlot#votingSlots} — non-canopy, falling back
 *                                    to all of them for an all-canopy region), or from the triage
 *                                    {@code verdict} when none of those is scored, or when the
 *                                    scored sample is not large enough to mean anything (see
 *                                    {@link #sampleSufficient}); never null. A woodland verdict
 *                                    runs on inverted polarity, so a rated wood does not set a sky
 *                                    band
 * @param scoredLocationCount         how many locations in this region carry a valid Claude
 *                                    rating — a <b>coverage</b> figure over every slot, canopy
 *                                    included, and deliberately NOT the population
 *                                    {@code displayVerdict} was derived from. The two differ for a
 *                                    wood-bearing region: a scored wood counts as evaluated (it is)
 *                                    and still does not vote. {@code BriefingHonestyFilter} tests
 *                                    this against its own canopy-inclusive scoreable count, and
 *                                    both flag arms render "N of M evaluated" against the whole
 *                                    slot list, so narrowing it would under-report a scored wood
 *                                    and could blank a region whose only evaluated location is one.
 *                                    0 means no Claude scores at all — the triage fallback produced
 *                                    the verdict
 * @param verdictLabel                 optional override for the pill label shown next to
 *                                     {@code displayVerdict}. {@code null} means "use the
 *                                     frontend's default label for the enum value". Currently
 *                                     populated only by the Gate 2 honesty override on the API
 *                                     read path when {@code scoredLocationCount == 0}.
 * @param confidence                   how reliable this region's verdict is, as a quiet channel
 *                                     layered alongside (never replacing) the sky-quality signal.
 *                                     Derived server-side from forecast horizon + rating spread by
 *                                     {@code ConfidenceDeriver} on the enrichment path. {@code null}
 *                                     means unknown (no scored locations) — the frontend reads that
 *                                     as provisional rather than falsely confident. Nullable, and
 *                                     absent from legacy cached payloads (deserialises to null).
 * @param meanRating                   the mean Claude rating across this region's scored locations
 *                                     for this date and event, rounded to 1dp — the number the grid
 *                                     cell prints as its star. {@code null} when nothing here is
 *                                     scored, which is a different statement from a low mean and
 *                                     must not render as one.
 *
 *                                     <p><b>It is the same computation as {@code displayVerdict},
 *                                     and that is the point.</b> Both come from one
 *                                     {@code BriefingRatingStats.Stats} in
 *                                     {@code BriefingService.enrichWithCachedScores}, so a cell's
 *                                     star and its verdict word can no longer disagree. The grid
 *                                     used to derive the star in the browser from a second endpoint
 *                                     ({@code /api/briefing/evaluate/scores}) joined on a region-name
 *                                     prefix, with a silent fallback — two fetches, two cache
 *                                     lifetimes, one cell. See
 *                                     {@code docs/engineering/plan-verdict-consolidation-plan.md}
 *                                     §1 D2.
 *
 *                                     <p><b>Unaffected by {@link #sampleSufficient}.</b> The minimum
 *                                     sample rule only ever changes {@code displayVerdict}, pick
 *                                     eligibility and ranking — the star reported here is always the
 *                                     rated mean, whatever the sample size, so a client reading this
 *                                     field alone cannot re-derive the verdict the rule withheld.
 *
 *                                     <p>Equal by construction to {@code BriefingWindow.Pick
 *                                     .averageRating} for the same region, which is derived from the
 *                                     same statistics over the same slots. Nullable, and absent from
 *                                     legacy cached payloads (deserialises to null); the serve path
 *                                     re-enriches, so a served payload always carries a fresh one.
 * @param bestRating                   the highest Claude rating across this region's
 *                                     <em>voting</em> slots for this date and event — the
 *                                     {@code best N★} figure the heat field's region rail prints.
 *                                     {@code null} when nothing that votes is scored.
 *
 *                                     <p><b>A spot signal, never a verdict</b> — the rule
 *                                     {@link BriefingWindow#bestRating} states one level up. It is
 *                                     one location's score while {@code meanRating} is the
 *                                     region's average, so {@code Poor · best 4★} is two true
 *                                     statements and the client must label it as one. There are
 *                                     now TWO {@code bestRating} fields on the wire — this one and
 *                                     {@link BriefingWindow#bestRating} — over two populations at
 *                                     two nesting levels. They are not interchangeable. (A third,
 *                                     the Close-to-home response's, was deleted on 2026-10-12.)
 *
 *                                     <p><b>The canopy fallback is per REGION, and in one case
 *                                     that differs from the window's answer.</b>
 *                                     {@link BriefingSlot#votingSlots} falls back to canopy slots
 *                                     when <em>this region</em> has no sky slot, while
 *                                     {@code PlanWindowProjector.canopyCounts} falls back only
 *                                     when the <em>whole window</em> is canopy. So an all-woodland
 *                                     region inside a window that also holds sky regions reports
 *                                     its wood here (say 5) while the window header reports the
 *                                     sky's best (say 4) — and {@code PlanWindowProjector.rank}
 *                                     drops that region from the window's own list entirely. This
 *                                     is deliberate: the alternative is a {@code bestRating} that
 *                                     disagrees with the {@code meanRating} and
 *                                     {@code displayVerdict} printed beside it on this same
 *                                     record, both of which are already per-region. A surface
 *                                     showing both levels at once must not present them as one
 *                                     number.
 *
 *                                     <p><b>Served rather than derived in the browser.</b> A
 *                                     client-side max over {@code slots} would re-create the
 *                                     aggregation class Phase 3 of the verdict consolidation moved
 *                                     server-side — and would do it without the canopy rule, so a
 *                                     rated wood would supply the number for a sky region. Taken
 *                                     from the same {@code BriefingRatingStats.Stats} as
 *                                     {@code meanRating} and {@code displayVerdict}, over
 *                                     {@link BriefingSlot#votingSlots} (non-canopy, with the
 *                                     all-canopy fallback), so the three cannot disagree about
 *                                     which population they describe and the best can never sit
 *                                     below the mean. Nullable, {@code NON_NULL}, no migration —
 *                                     the {@code confidence} precedent; legacy cached payloads
 *                                     deserialise to null. That precedent is one-directional
 *                                     in principle: an older image reading a newer payload would
 *                                     meet an unknown key. This record, and every record in the
 *                                     briefing tree, carries
 *                                     {@code @JsonIgnoreProperties(ignoreUnknown = true)}, so the
 *                                     Jackson 2 mapper in {@code AppConfig} (which reads
 *                                     {@code daily_briefing_cache} in
 *                                     {@code BriefingService.loadPersistedBriefing}) tolerates an
 *                                     additive or a removed field in either direction.
 * @param meanRatingDelta              how far {@code meanRating} has moved since the previous
 *                                     briefing build — the Plan strip's movement chip. Positive is
 *                                     an improvement, 1dp, {@code null} when there is nothing to
 *                                     compare against (no previous build on record, this region
 *                                     absent from it, or either side unscored). A measured
 *                                     {@code 0.0} is a real answer and is NOT nulled: the strip
 *                                     marks "did not move" differently from "we do not know".
 *
 *                                     <p><b>The current side is the SERVE-time mean, so this
 *                                     includes post-build drift.</b> {@code enrichWithCachedScores}
 *                                     re-derives {@code meanRating} on every request, while the
 *                                     comparand was written once at the end of the previous
 *                                     {@code refreshBriefing}. So a batch that re-scored this
 *                                     region after that build shows up here. That is the honest
 *                                     quantity — it is what the reader's screen moved by — but it
 *                                     is not literally "the change the last build made", and a
 *                                     surface must not word it as one. The strip says "since the
 *                                     last forecast run", which is true of both readings.
 *
 *                                     <p>⚠️ <b>It is a weather signal that a ROSTER change also
 *                                     moves.</b> Both sides are means over each build's own voting
 *                                     population, so adding, disabling (including the automatic
 *                                     disable after three failures) or retyping a location shifts
 *                                     the number with no weather behind it — and the partial-failure
 *                                     branch of {@code refreshBriefing} deliberately snapshots a
 *                                     degraded roster, so the recovery of those locations reports as
 *                                     movement on the next build. {@code briefing_region_snapshot
 *                                     .voting_count} records the population precisely so a later
 *                                     reader can detect this; nothing consumes it yet, and no
 *                                     surface qualifies the chip for it. Suppressing on any change
 *                                     of population was considered and rejected — a batch scoring
 *                                     one more location changes it too, and that IS the movement.
 *
 *                                     <p>Attached at serve time, AFTER {@code BriefingHonestyFilter}
 *                                     — a blanked region carries a null {@code meanRating} and so
 *                                     can never acquire a delta. Nullable, {@code NON_NULL}, no
 *                                     migration: the {@code confidence} precedent, and legacy
 *                                     cached payloads deserialise to null.
 * @param sampleSufficient             whether this region's Claude ratings are a large enough
 *                                     sample to set {@code displayVerdict} and qualify as a BEST BET
 *                                     / ALSO GOOD pick — see {@code VerdictSampleGate}. {@code true}
 *                                     when its voting-roster rated count and examined coverage both
 *                                     clear the gate's thresholds; {@code false} otherwise, including
 *                                     when nothing at all is rated. Computed fresh on both the build
 *                                     and serve paths by {@code BriefingRegionEvaluationRollup}, so
 *                                     it always describes the CURRENT rating population rather than
 *                                     whatever a stale persisted value once said.
 *
 *                                     <p><b>Independent of {@link #forcedSample}.</b> A region can be
 *                                     insufficient by this raw test and still set its verdict, because
 *                                     the force-evaluation exemption (below) is a separate signal —
 *                                     the two fields let a client tell "crowned on a large enough
 *                                     sample" apart from "crowned on forced headline ratings" rather
 *                                     than collapsing both into one boolean.
 *
 *                                     <p>Nullable, {@code NON_NULL}, no migration — the
 *                                     {@code confidence} precedent. {@code null} on a payload cached
 *                                     before this field existed, and it must read as <b>unknown</b>,
 *                                     never as sufficient — the safe direction, the same reasoning
 *                                     {@code ConfidenceDeriver}'s null case already uses.
 * @param forcedSample                 whether at least one of this region's CURRENTLY rated voting
 *                                     slots carries a rating written by a force evaluation — see
 *                                     {@code ForceEvalHeadlineSelector} and
 *                                     {@code BriefingEvaluationResult#forced}. A region with
 *                                     this {@code true} is exempt from the {@link #sampleSufficient}
 *                                     gate outright: its verdict and ranking order follow the rated
 *                                     average exactly as they did before the minimum-sample rule
 *                                     existed (but, since 2026-10-22, it is NOT pick-eligible: a
 *                                     pick needs a sufficient sample, see
 *                                     {@link #pickEligible()}), and its confidence takes no extra
 *                                     floor from that rule. Owner decision, 2026-09-29: force-evaluation exists to
 *                                     crown a far-out day with real Claude evidence, and a
 *                                     minimum-sample rule with no exemption would have left it
 *                                     spending calls for stars alone, since a handful of forced
 *                                     ratings can never reach the sample gate on its own.
 *
 *                                     <p>"Currently" matters: each slot's {@code forced} flag is
 *                                     provenance stamped ONCE, at write time, by {@code
 *                                     ForecastResultHandler#buildResult} — from the task that
 *                                     actually produced the rating, never inferred from a
 *                                     disposition's timestamp (that approach was tried and found
 *                                     provably wrong, since a slot's dispositions are anchored to
 *                                     the CYCLE's first job run rather than the specific bucket that
 *                                     force-evaluated it — see {@code
 *                                     BriefingEvaluationResult#forced}'s own javadoc for the full
 *                                     history). So a later ordinary evaluation ends the exemption for
 *                                     that slot simply by overwriting the stored result with one that
 *                                     carries no forced marker, and the parent stability-skip
 *                                     retraction (see the "Where a rating lives" table in CLAUDE.md)
 *                                     clears a forced rating outright the next time a nightly cycle
 *                                     declines to re-look at it — so the exemption lasts at most
 *                                     until the next nightly run unless the slot is forced or
 *                                     evaluated again.
 *
 *                                     <p>Nullable, {@code NON_NULL}, no migration — the
 *                                     {@code confidence} precedent; {@code null} on a legacy payload
 *                                     reads as unknown, never as exempt.
 * @param coverageReason               why the honesty filter blanked this region, for a reader that
 *                                     must tell a real weather stand-down ({@link
 *                                     CoverageReason#STOOD_DOWN}) from the "no record" the filter
 *                                     words AWAITING ({@link CoverageReason#UNKNOWN}). Set ONLY by
 *                                     {@code BriefingHonestyFilter}'s zero-coverage rewrite on the
 *                                     serve path, so it is never persisted into {@code
 *                                     daily_briefing_cache}; {@code null} on every region the filter
 *                                     did not blank and on a legacy payload, which reads as "not
 *                                     known" (never as a stand-down). Ask PhotoCast reads it (the window spread's
 *                                     region tallies) and the Plan card reads it through the window
 *                                     ({@link BriefingWindow#coverageReason}), which carries the reason of the
 *                                     blanked region whose word it wears.
 *                                     Every {@code with...} method below carries it, because the
 *                                     assembler rebuilds each region after the filter.
 * @param picksBestRating             the highest rating among the places a Lite reader may see ratings for,
 *                                     over this region's <em>voting</em> slots ({@link BriefingSlot#votingSlots},
 *                                     the region's own canopy rule, taken on the full slot list before any
 *                                     place was gated). Set ONLY by {@code LitePickShaper.shapeRegion}, last in
 *                                     its chain, and only on a shaped response; {@code null} (and then absent
 *                                     from the JSON) on every unshaped response, when no allowed place is
 *                                     rated, when the region has no allowed slot, and on a region the honesty
 *                                     filter blanked. It is a served figure because {@link #bestRating} is
 *                                     stripped for a Lite reader and a client-side max over the served slots
 *                                     would drop the canopy rule. Neighbour outliers are included exactly as
 *                                     {@link #bestRating} includes them. Every {@code with...} method carries it.
 * @param fog                         {@code TRUE} when this blanked region's {@link CoverageReason#STOOD_DOWN} was
 *                                     mostly weather triage's visibility rule (the label reads "Fog forecast"),
 *                                     so a card can say "fog" from the served fact rather than parsing the label.
 *                                     Set ONLY by {@code BriefingHonestyFilter}'s rewrite on the serve path (and
 *                                     by its reach-tier twin), when true; {@code null} (absent from the JSON) on
 *                                     every other region. Serve-time, never persisted. Every {@code with...}
 *                                     method carries it (unscored-reason-card-plan 3.2)
 * @param sky                         the most common sky ({@link SkyCondition#commonOf}) over this blanked
 *                                     region's scoreable slots, set ONLY by {@code BriefingHonestyFilter}'s
 *                                     rewrite and ONLY for a {@link CoverageReason#STOOD_DOWN} region, so the
 *                                     card's Best row can suggest what to do instead by the weather
 *                                     (rest-line-plan 3); {@code null} (absent from the JSON) on every other
 *                                     region. Serve-time, never persisted. Every {@code with...} method carries it
 * @param changeable                  {@code TRUE} when this blanked region is {@link CoverageReason#NOT_ATTEMPTED}
 *                                     while still inside the rated horizon (T+2 and T+3), i.e. Gate 4 waited for
 *                                     the weather pattern to settle rather than the date being out of range, so a
 *                                     card can say "undecided" instead of "too far out"
 *                                     (changeable-plan 2). Set ONLY by {@code BriefingHonestyFilter}'s rewrite;
 *                                     {@code null} (absent from the JSON) on every other region. Serve-time, never
 *                                     persisted. Every {@code with...} method carries it
 * @param worthItCount                how many of the region's places are rated 4 or 5, over the same slots as
 *                                     {@code displayVerdict} and {@code meanRating}. On a response shaped by a Lite
 *                                     reader's picks, over the allowed places only. {@code null} (absent from the
 *                                     JSON) wherever the mean may not be printed beside the word (neither
 *                                     {@link #verdictEligible} nor {@code UNRATED}), where no counted place is rated,
 *                                     on a woods-only region, and on a payload cached before the field existed
 * @param placeCount                  how many places the region holds for this window, rated or not: the
 *                                     denominator of {@code worthItCount}, null exactly when it is. The voting slots
 *                                     ({@link BriefingSlot#votingSlots}); a Lite reader's allowed ones when shaped
 */
@JsonIgnoreProperties(value = "earlyPromise", allowGetters = true, ignoreUnknown = true)
public record BriefingRegion(
        String regionName,
        Verdict verdict,
        String summary,
        List<String> tideHighlights,
        List<BriefingSlot> slots,
        Double regionTemperatureCelsius,
        Double regionApparentTemperatureCelsius,
        Double regionWindSpeedMs,
        Integer regionWeatherCode,
        String glossHeadline,
        String glossDetail,
        DisplayVerdict displayVerdict,
        int scoredLocationCount,
        String verdictLabel,
        Confidence confidence,
        @JsonInclude(JsonInclude.Include.NON_NULL) Double meanRating,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer bestRating,
        @JsonInclude(JsonInclude.Include.NON_NULL) Double meanRatingDelta,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean sampleSufficient,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean forcedSample,
        @JsonInclude(JsonInclude.Include.NON_NULL) CoverageReason coverageReason,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer picksBestRating,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean fog,
        @JsonInclude(JsonInclude.Include.NON_NULL) SkyCondition sky,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean changeable,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer worthItCount,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer placeCount) {

    /**
     * Canonical constructor: takes immutable copies of {@code tideHighlights} and {@code slots}, so
     * a caller's later changes to the lists it passed cannot alter this region. A null list is
     * rejected with a {@link NullPointerException}.
     */
    public BriefingRegion {
        tideHighlights = List.copyOf(tideHighlights);
        slots = List.copyOf(slots);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code changeable} canonical signature, so every
     * existing 24-arg call site keeps compiling. Defaults {@code changeable} to {@code null}.
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     * @param bestRating                       the voting max, or null
     * @param meanRatingDelta                  the 1dp movement since the last build, or null
     * @param sampleSufficient                 whether the raw sample-size test passed, or null
     * @param forcedSample                     whether the force-evaluation exemption applies, or null
     * @param coverageReason                   why the honesty filter blanked the region, or null
     * @param picksBestRating                  the picks-only best rating, or null
     * @param fog                              TRUE for a visibility stand-down, or null
     * @param sky                              the common sky of a stood-down region, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating, Integer bestRating, Double meanRatingDelta,
            Boolean sampleSufficient, Boolean forcedSample, CoverageReason coverageReason,
            Integer picksBestRating, Boolean fog, SkyCondition sky) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, bestRating,
                meanRatingDelta, sampleSufficient, forcedSample, coverageReason, picksBestRating, fog, sky, null,
                null, null);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code sky} canonical signature, so every
     * existing 23-arg call site keeps compiling. Defaults {@code sky} to {@code null}.
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     * @param bestRating                       the voting max, or null
     * @param meanRatingDelta                  the 1dp movement since the last build, or null
     * @param sampleSufficient                 whether the raw sample-size test passed, or null
     * @param forcedSample                     whether the force-evaluation exemption applies, or null
     * @param coverageReason                   why the honesty filter blanked the region, or null
     * @param picksBestRating                  the picks-only best rating, or null
     * @param fog                              TRUE for a visibility stand-down, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating, Integer bestRating, Double meanRatingDelta,
            Boolean sampleSufficient, Boolean forcedSample, CoverageReason coverageReason,
            Integer picksBestRating, Boolean fog) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, bestRating,
                meanRatingDelta, sampleSufficient, forcedSample, coverageReason, picksBestRating, fog, null);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code fog} canonical signature, so every
     * existing 22-arg call site keeps compiling. Defaults {@code fog} to {@code null} ("not a fog stand-down").
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     * @param bestRating                       the voting max, or null
     * @param meanRatingDelta                  the 1dp movement since the last build, or null
     * @param sampleSufficient                 whether the raw sample-size test passed, or null
     * @param forcedSample                     whether the force-evaluation exemption applies, or null
     * @param coverageReason                   why the honesty filter blanked the region, or null
     * @param picksBestRating                  the picks-only best rating, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating, Integer bestRating, Double meanRatingDelta,
            Boolean sampleSufficient, Boolean forcedSample, CoverageReason coverageReason,
            Integer picksBestRating) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, bestRating,
                meanRatingDelta, sampleSufficient, forcedSample, coverageReason, picksBestRating, null);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code picksBestRating} canonical
     * signature, so every existing 21-arg call site (the honesty filter's full rewrite, the rollup) keeps
     * compiling. Defaults {@code picksBestRating} to {@code null}: only {@code LitePickShaper} sets it.
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     * @param bestRating                       the voting max, or null
     * @param meanRatingDelta                  the 1dp movement since the last build, or null
     * @param sampleSufficient                 whether the raw sample-size test passed, or null
     * @param forcedSample                     whether the force-evaluation exemption applies, or null
     * @param coverageReason                   why the honesty filter blanked the region, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating, Integer bestRating, Double meanRatingDelta,
            Boolean sampleSufficient, Boolean forcedSample, CoverageReason coverageReason) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, bestRating,
                meanRatingDelta, sampleSufficient,
                forcedSample, coverageReason, null);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code coverageReason} canonical
     * signature, so every existing 21-arg call site keeps compiling. Defaults {@code coverageReason}
     * to {@code null} ("not blanked by the honesty filter, or not known").
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     * @param bestRating                       the voting max, or null
     * @param meanRatingDelta                  the 1dp movement since the last build, or null
     * @param sampleSufficient                 whether the raw sample-size test passed, or null
     * @param forcedSample                     whether the force-evaluation exemption applies, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating, Integer bestRating, Double meanRatingDelta,
            Boolean sampleSufficient, Boolean forcedSample) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, bestRating,
                meanRatingDelta, sampleSufficient,
                forcedSample, null);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code sampleSufficient}/
     * {@code forcedSample} canonical signature (the shape that carried {@code meanRatingDelta} as
     * its last component). Defaults both new fields to {@code null} ("unknown", never "sufficient"
     * or "exempt") so every existing 19-arg call site keeps compiling unchanged; the enrichment
     * path attaches derived values via {@link #withSampleSufficient} and {@link #withForcedSample}.
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     * @param bestRating                       the voting max, or null
     * @param meanRatingDelta                  the 1dp movement since the last build, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating, Integer bestRating, Double meanRatingDelta) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, bestRating,
                meanRatingDelta, null, null);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code meanRating} canonical
     * signature. Defaults both {@code meanRating} and {@code bestRating} to {@code null} (nothing
     * scored) so every existing 16-arg call site keeps compiling; the enrichment path attaches
     * derived values via {@link #withMeanRating} and {@link #withBestRating}, and the honesty
     * filter's zero-coverage rewrite deliberately leaves both null — a blanked region has no
     * rating of any kind to report.
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, null, null, null);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code bestRating} canonical
     * signature. Defaults {@code bestRating} to {@code null} (nothing that votes is scored), the
     * same shape as the {@code meanRating} and {@code confidence} constructors above and for the
     * same reason: the enrichment path attaches the derived value via {@link #withBestRating}, and
     * the other construction sites — the hierarchy builder, and the honesty filter's zero-coverage
     * rewrite — have no rating rollup to hand and must not invent one. (The gloss pass is NOT one
     * of them: it goes through {@link #withGloss}, which carries every field.)
     *
     * <p>Its real callers are two test helpers that rebuild a whole existing region positionally
     * — exactly the trap {@link #withBestRating} names — so they append
     * {@code .withBestRating(r.bestRating())} rather than rely on this default.
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, null, null);
    }

    /**
     * Returns a copy of this region carrying the given mean rating.
     *
     * <p>A wither for the same reason as {@link #withConfidence}: the enrichment path computes it
     * from statistics it already holds, and rebuilding the record positionally there is how a
     * later-added component gets silently defaulted away.
     *
     * @param newMeanRating the 1dp mean across scored locations, or null when none is scored
     * @return a copy carrying the mean
     */
    public BriefingRegion withMeanRating(Double newMeanRating) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, newMeanRating,
                bestRating, meanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region carrying the given best rating.
     *
     * <p>A wither for the same reason as {@link #withMeanRating}: the enrichment path computes it
     * from statistics it already holds, and rebuilding the record positionally there is how a
     * later-added component gets silently defaulted away.
     *
     * @param newBestRating the highest rating across the voting slots, or null when none is scored
     * @return a copy carrying the best rating
     */
    public BriefingRegion withBestRating(Integer newBestRating) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                newBestRating, meanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region carrying the given movement figure.
     *
     * <p>A wither for the same reason as {@link #withMeanRating}, and used from the same place —
     * except that this one runs at serve time only, and <em>after</em> the honesty filter, so a
     * blanked region can never acquire one.
     *
     * @param newMeanRatingDelta the 1dp change since the previous build, or null when unknown
     * @return a copy carrying the delta
     */
    public BriefingRegion withMeanRatingDelta(Double newMeanRatingDelta) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                bestRating, newMeanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region carrying whether its rated sample is large enough to set its
     * verdict and qualify as a pick — see the {@link #sampleSufficient} field javadoc.
     *
     * <p>A wither for the same reason as {@link #withMeanRating}: {@code
     * BriefingRegionEvaluationRollup} computes it from statistics it already holds, on both the
     * build and serve paths, and rebuilding the record positionally there is how a later-added
     * component gets silently defaulted away.
     *
     * @param newSampleSufficient whether the raw sample-size test passed, or null when unknown
     * @return a copy carrying the flag
     */
    public BriefingRegion withSampleSufficient(Boolean newSampleSufficient) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                bestRating, meanRatingDelta, newSampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region carrying whether it is exempt from {@link #sampleSufficient}
     * because at least one of its currently rated voting slots was force-evaluated — see the
     * {@link #forcedSample} field javadoc.
     *
     * <p>A wither for the same reason as {@link #withSampleSufficient}.
     *
     * @param newForcedSample whether the force-evaluation exemption applies, or null when unknown
     * @return a copy carrying the flag
     */
    public BriefingRegion withForcedSample(Boolean newForcedSample) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                bestRating, meanRatingDelta, sampleSufficient, newForcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region carrying the given picks-only best rating — see the
     * {@link #picksBestRating} field javadoc. Set only by {@code LitePickShaper}.
     *
     * @param newPicksBestRating the highest allowed-place rating over the voting slots, or null
     * @return a copy carrying it
     */
    public BriefingRegion withPicksBestRating(Integer newPicksBestRating) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                bestRating, meanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                newPicksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region with the two place counts replaced.
     *
     * @param newWorthItCount the places rated 4 or 5, or null
     * @param newPlaceCount   the places the window could rate, or null
     * @return a new region, every other field unchanged
     */
    public BriefingRegion withPlaceCounts(Integer newWorthItCount, Integer newPlaceCount) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                bestRating, meanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, newWorthItCount, newPlaceCount);
    }

    /**
     * Whether this region's ratings are trusted enough to set its own verdict, crown a pick, or
     * outrank another region on their raw averages — the verdict-
     * minimum-sample rule ({@code VerdictSampleGate}) plus its force-evaluation exemption, both
     * already resolved onto the region by {@code BriefingRegionEvaluationRollup} at enrichment
     * time.
     *
     * <p><b>The ONE shared test — round 10 (P1-B).</b> Originally private to {@code
     * PlanWindowProjector} (the Plan tab's own ranking), a Codex review found the (since
     * retired) best-bet advisor recomputed rating coverage independently and never consulted
     * this test at all, so an insufficient, non-exempt region — one the Plan tab correctly
     * withholds a rating-derived verdict from — could still be named as a pick. Moved here, onto
     * the record every call site already holds a reference to, so there is exactly one method to
     * call and no second copy of the condition to drift from this one.
     *
     * <p>{@code null} on either field — a payload cached before this rule existed — reads as
     * <b>not</b> eligible, the safe direction: the same convention {@link #sampleSufficient} and
     * {@link #forcedSample}'s own field javadoc document.
     *
     * @return true when the region is either a sufficient sample or force-evaluation exempt
     */
    public boolean verdictEligible() {
        return Boolean.TRUE.equals(sampleSufficient) || Boolean.TRUE.equals(forcedSample);
    }

    /**
     * Whether this region may be named a pick: BEST BET or ALSO GOOD on the Plan tab, or an Ask pick. Owner
     * decision, 2026-10-22: a pick is a recommendation to drive somewhere, and a handful of
     * force-evaluated ratings in a large region is too thin a basis for one, so unlike {@link
     * #verdictEligible()} this does NOT count the {@link #forcedSample} exemption — a sufficient
     * sample only. The exemption still sets the verdict word, stars and ordering.
     *
     * <p>{@code null} (a payload cached before the rule existed) reads as not eligible.
     *
     * @return true only when the region's rated sample cleared {@code VerdictSampleGate}
     */
    public boolean pickEligible() {
        return Boolean.TRUE.equals(sampleSufficient);
    }

    /**
     * Whether this region's "Worth it" rests on an early, thin sample, so a card may say "Early promise": the word
     * is {@code WORTH_IT}, it is there only through the {@link #forcedSample} exemption (not a
     * {@link #sampleSufficient sufficient} sample) and at least one voting place is still left to rate: unrated, and
     * not stood down by the weather ({@link BriefingSlot#triaged}), which is not waiting for a rating. It qualifies
     * the free verdict; it is never a pick, and it moves no verdict, star or order (owner, 2026-12-22).
     *
     * <p>Derived, serialised and read-only: never a record component, so it takes no part in equality or in any
     * constructor, and a cached payload carrying it reads back without it. The home card reads the copy
     * {@code PlanWindowProjector} puts on {@link BriefingWindow#earlyPromise}; this one answers for the origin's own
     * region (away) and for a drive tier's pruned region.
     *
     * <p>On a body shaped for a Lite reader's picks the unpicked places carry no rating
     * ({@link BriefingSlot#forGated}), so a gated region is judged from {@link #scoredLocationCount} instead: fewer
     * rated places (woods included) than voting places that were not stood down proves one is left to rate. It can
     * only stay silent where the unshaped answer would speak, never the reverse.
     *
     * @return TRUE, or null (absent from the JSON) when it does not apply
     */
    @JsonProperty("earlyPromise")
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public Boolean earlyPromise() {
        if (displayVerdict != DisplayVerdict.WORTH_IT || !Boolean.TRUE.equals(forcedSample) || pickEligible()) {
            return null;
        }
        List<BriefingSlot> voting = BriefingSlot.votingSlots(slots);
        boolean gated = voting.stream().anyMatch(slot -> Boolean.TRUE.equals(slot.gated()));
        boolean unrated = gated
                ? scoredLocationCount < voting.stream().filter(slot -> !slot.triaged()).count()
                : voting.stream().anyMatch(slot -> slot.claudeRating() == null && !slot.triaged());
        return unrated ? Boolean.TRUE : null;
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-{@code meanRatingDelta}
     * canonical signature. Defaults {@code meanRatingDelta} to {@code null} (nothing to compare
     * against), the same shape and the same reason as the three constructors above it: movement is
     * attached on the serve path via {@link #withMeanRatingDelta}, and no construction site that
     * predates this field has a previous build to hand.
     *
     * @param regionName                       display name
     * @param verdict                          triage verdict
     * @param summary                          one-line summary
     * @param tideHighlights                   tide summary lines
     * @param slots                            per-location assessments
     * @param regionTemperatureCelsius         representative temperature
     * @param regionApparentTemperatureCelsius feels-like temperature
     * @param regionWindSpeedMs                representative wind speed
     * @param regionWeatherCode                WMO weather code
     * @param glossHeadline                    Claude gloss headline
     * @param glossDetail                      Claude gloss detail
     * @param displayVerdict                   unified colour/label signal
     * @param scoredLocationCount              how many locations contributed a rating
     * @param verdictLabel                     pill-label override
     * @param confidence                       derived confidence, or null
     * @param meanRating                       the 1dp voting mean, or null
     * @param bestRating                       the voting max, or null
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel, Confidence confidence,
            Double meanRating, Integer bestRating) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, confidence, meanRating, bestRating, null);
    }

    /**
     * Returns a copy of this region carrying the given derived confidence. Used by
     * the enrichment path to attach the {@code ConfidenceDeriver} result after the
     * region has been (re)built with its fresh verdict, without reconstructing it.
     *
     * @param newConfidence the derived confidence (may be {@code null} for unknown)
     * @return a copy with {@code confidence == newConfidence}
     */
    public BriefingRegion withConfidence(Confidence newConfidence) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, newConfidence, meanRating,
                bestRating, meanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region with new Claude gloss prose, preserving every other field.
     * Used by the gloss-generation pass to attach the headline/detail without reconstructing the
     * region — a plain constructor call would silently drop later-added fields (this is exactly
     * how the confidence channel was being wiped on the build path before this wither existed).
     *
     * @param newGlossHeadline the short gloss headline (nullable)
     * @param newGlossDetail   the 2-3 sentence gloss detail (nullable)
     * @return a copy carrying the new gloss, all other fields unchanged
     */
    public BriefingRegion withGloss(String newGlossHeadline, String newGlossDetail) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, newGlossHeadline, newGlossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                bestRating, meanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Returns a copy of this region carrying the given slots, every other field unchanged.
     *
     * <p>A wither for the same reason {@link #withGloss} is one: {@code BriefingService}'s
     * serve-time simulated-eclipse overlay rewrites only the slots (attaching
     * {@code BriefingSlot.eclipse} to whichever ones carry none), and a positional rebuild at that
     * call site would silently drop whatever later field this record grows next — the exact trap
     * this file's other witherss already exist to close.
     *
     * @param newSlots the replacement per-location assessments
     * @return a copy carrying them
     */
    public BriefingRegion withSlots(List<BriefingSlot> newSlots) {
        return new BriefingRegion(regionName, verdict, summary, tideHighlights, newSlots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius, regionWindSpeedMs,
                regionWeatherCode, glossHeadline, glossDetail, displayVerdict,
                scoredLocationCount, verdictLabel, confidence, meanRating,
                bestRating, meanRatingDelta, sampleSufficient, forcedSample, coverageReason,
                picksBestRating, fog, sky, changeable, worthItCount, placeCount);
    }

    /**
     * Backwards-compatible convenience constructor matching the pre-confidence
     * canonical signature. Defaults {@code confidence} to {@code null} (unknown)
     * so the many existing 14-arg call sites — including the honesty filter's full
     * rewrite — keep compiling unchanged; the
     * enrichment path attaches a derived value via {@link #withConfidence}.
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount,
            String verdictLabel) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, verdictLabel, null);
    }

    /**
     * Convenience constructor for enrichment paths that have computed the
     * Claude-rating rollup but do not need to override the pill label.
     * Defaults {@code verdictLabel} to {@code null} (frontend uses the default
     * label for the enum value).
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail,
            DisplayVerdict displayVerdict, int scoredLocationCount) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                displayVerdict, scoredLocationCount, null);
    }

    /**
     * Convenience constructor for callers that have not yet computed the
     * Claude-rating rollup. Defaults {@code displayVerdict} to the triage
     * fallback mapping of {@code verdict} and {@code scoredLocationCount} to
     * zero. Production enrichment paths overwrite both once the Claude scores
     * are merged onto the slots.
     */
    public BriefingRegion(String regionName, Verdict verdict, String summary,
            List<String> tideHighlights, List<BriefingSlot> slots,
            Double regionTemperatureCelsius, Double regionApparentTemperatureCelsius,
            Double regionWindSpeedMs, Integer regionWeatherCode,
            String glossHeadline, String glossDetail) {
        this(regionName, verdict, summary, tideHighlights, slots,
                regionTemperatureCelsius, regionApparentTemperatureCelsius,
                regionWindSpeedMs, regionWeatherCode, glossHeadline, glossDetail,
                DisplayVerdict.resolve(null, verdict), 0, null);
    }
}
