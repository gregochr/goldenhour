package com.gregochr.goldenhour.eval;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.gregochr.goldenhour.model.AtmosphericData;

import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * The sky-rating eval fixture set and the loader that deserialises a frozen JSON fixture into an
 * {@link AtmosphericData}.
 *
 * <p><b>Loader fidelity.</b> The mapper here mirrors the production replay engine
 * (the former replay mapper, since deleted): a Jackson 2 {@code ObjectMapper} with {@link JavaTimeModule}, so
 * {@code LocalDateTime} round-trips and a captured-real export written by that engine deserialises
 * byte-for-byte. Unknown properties are ignored so a captured fixture survives later
 * {@code AtmosphericData} schema additions.
 *
 * <p><b>The fixture set.</b> Both halves of the range are present — strong (proves the scorer does
 * not under-rate good conditions) and flat/middling (proves it is not always-high) — because the
 * pass rate is only meaningful if both halves pass.
 *
 * <p><b>Real days, real bands.</b> Nine of the eleven fixtures are real days: eight ported verbatim from
 * the old {@code PromptRegressionTest}, and {@code copt-hill-2dec-cloudless}, captured from production on
 * 2 December 2026. Each carries real Open-Meteo / production input <em>and</em> the band Chris
 * actually observed at that location. Real provenance is the most credible foundation, so
 * augmentation is taken as the day's reality, not forced — some real days carry full augmentation
 * (directional cloud + cloud-approach trend), others only what was persisted that run (Angel of the
 * North is observer-point only). {@code SkyRatingEvalFixturesTest} therefore verifies each fixture
 * deserialises <em>faithfully</em> (no silent field-name defaults), not that every one is fully
 * augmented. The two exceptions are {@code middling-hazy-mixed}, hand-authored to cover a low-middle
 * band ({2,3}) no real day supplies, and {@code far-corridor-blanket-canvas}, hand-authored to fire
 * the one label no real day does. Three fixtures carry tide and exercise the
 * {@code CoastalPromptBuilder} path.
 *
 * <p><b>Strong-side coverage.</b> {@code low-hauxley-4oct-worth-going} (coastal) and
 * {@code steel-rigg-24oct-worth-going} (inland) are the two newest real "worth going" mornings,
 * serialised from the fully-augmented inputs production actually sent and pinned to the stored
 * production prompts by {@code SkyRatingEvalPortedFixtureFidelityTest}. Both are rated exactly 4,
 * so a model that under-rates a good sky fails them. They partly answer the angel TODO below
 * (strong, fully-augmented real days now exist), but the "can it return a 5?" gap is still open:
 * both bands are exactly 4, so nothing here would catch a model that never reaches a 5.
 *
 * <p><b>One registry, one paid class.</b> {@code SkyRatingRegressionTest} runs every fixture (quick
 * mode, or pass^k with {@code -Dsky.runs=8}); a fixture with a non-null
 * {@link SkyRatingEvalFixture#regression()} also has its fiery and golden bounds checked, while the
 * two hand-authored fixtures check the band only.
 *
 * <p>A new captured-real day slots in by dropping its exported {@code atmospheric_data_json} here
 * and adding a registry line. A fully-augmented spectacular (5) day from current prod would close
 * the remaining gap.
 */
public final class SkyRatingEvalFixtures {

    private static final String FIXTURE_ROOT = "/eval/fixtures/";

    /**
     * The registered fixtures. See class Javadoc for the sourcing policy.
     */
    public static final List<SkyRatingEvalFixture> ALL = List.of(
            new SkyRatingEvalFixture(
                    "copt-hill-5mar-washout",
                    "Real day, ported from PromptRegressionTest#coptHill_5Mar2026_sunset_blocked"
                            + "SolarHorizon (input + observed band verbatim). Near-clear observer point "
                            + "but the solar horizon is blocked (67% low / 100% high) — observed a total "
                            + "washout. MONITORED (gated=false), not because the band is soft but because "
                            + "67% low cloud sits right on the 60% block line: the scorer clusters within "
                            + "a session and flips between sessions (seen at 6/8, 0/8, 8/8, 0/8), so a "
                            + "single pass^k run is one effective sample, not a verdict. Band stays {1,2} "
                            + "(the day was a washout — a 3 would be a real over-rating); the weekly "
                            + "recorder still trends it. A decisively-blocked day (90%+ low) would be a "
                            + "stable gated monitor — capture one when convenient.",
                    RatingBand.atMost(2),
                    "copt-hill-5mar-washout.json",
                    false,
                    new RegressionBounds(RatingBand.atMost(2), null, 25, null, 35)),
            // RETIRED: angel-of-the-north-2mar-spectacular (observer-only) — obsolete. The app now
            // always augments forecasts with directional cloud, so an observer-only input is a shape
            // production no longer produces; and the {4,5} band came from the observed evening while
            // the fixture's input (100% high cloud, no clear-horizon data) only justifies a cautious
            // 3 — a right-answer-to-the-wrong-question test. TODO: replace with a captured-real,
            // FULLY-AUGMENTED spectacular day from current prod to restore a "can it return a 5?"
            // probe (st-marys-10mar-moderate covers the {4} strong-but-not-spectacular half meanwhile).
            new SkyRatingEvalFixture(
                    "st-marys-10mar-moderate",
                    "Real day, ported from PromptRegressionTest#stMarysLighthouse_10Mar2026_sunrise_"
                            + "moderate (prod forecast_evaluation). Clear low cloud under a thick "
                            + "mid/high canvas, observed 4★ — and the prompt's own rule caps this "
                            + "scenario at 4 (never 5), so the band is the exact observed {4}. Coastal "
                            + "(tide) — exercises CoastalPromptBuilder.",
                    RatingBand.exactly(4),
                    "st-marys-10mar-moderate.json",
                    new RegressionBounds(RatingBand.exactly(4), 30, 85, 30, 85)),
            new SkyRatingEvalFixture(
                    "copt-hill-11mar-false-positive",
                    "Real day, ported from PromptRegressionTest#coptHill_11Mar2026_sunset_cloud"
                            + "ApproachFalsePositive. Clear event-time snapshot but a cloud bank "
                            + "approaching upwind — must not be fooled into a high score. Fully "
                            + "augmented (directional + cloud-approach). ⚠️ GROUND TRUTH IS 2★: "
                            + "production predicted 4★, the bank arrived, and the sunset was a "
                            + "~2★ disappointment. The band was {1,2} to match that until the "
                            + "2026-08-18 veto demotion, and it reads {1,3} now BY DESIGN, not by "
                            + "absorption — the combined approach signal became a bounded penalty "
                            + "capped at 3, so this day rates at most 3 and the band pins that "
                            + "specified behaviour. The accepted price is recorded in "
                            + "cloud-approach-veto-fix.md §4 (D2) and §9 and in "
                            + "veto-demotion-plan.md §3. The UPPER EDGE is the live guard: a 4 "
                            + "here means the cap stopped binding, which is exactly what the "
                            + "first cut of the demotion did (4★ on 8/8 runs) before the "
                            + "precedence clause was added. The route back to {1,2} is a "
                            + "measured cap-2-on-high-peak rule — see the veto doc's F6.",
                    new RatingBand(1, 3),
                    "copt-hill-11mar-false-positive.json",
                    new RegressionBounds(new RatingBand(1, 3), null, 70, null, 65)),
            new SkyRatingEvalFixture(
                    "copt-hill-15mar-overcast",
                    "Real day, ported from PromptRegressionTest#coptHill_15Mar2026_sunset_total"
                            + "OvercastWithApproach. Building trend and an upwind bank the model "
                            + "under-called. Fully augmented. ⚠️ GROUND TRUTH IS 1-2★, AND CHRIS "
                            + "WAS THERE: he was physically present on 15 March 2026 and it was a "
                            + "real washout. That observation is not superseded by anything below. "
                            + "The band reads {1,3} since the 2026-08-18 veto demotion BY DESIGN — "
                            + "and the mechanism is worth knowing before anyone calls it a bug. "
                            + "The OBSERVER point was overcast (100% low / 99% mid) but the SOLAR "
                            + "HORIZON reads 39% low with a 65% mid canvas, and the prompt orders "
                            + "scoring from the directional data — so the >60% blocked ceiling "
                            + "never applied here and the veto was the ONLY rule holding this day "
                            + "down. Cap the veto at 3 and 3 is what a directionally-clearing sky "
                            + "with a canvas earns. Accepted price, recorded in "
                            + "cloud-approach-veto-fix.md §4 (D2) and §9 and in "
                            + "veto-demotion-plan.md §3; the upper edge is the live guard (a 4 "
                            + "means the cap stopped binding). Route back to {1,2}: a measured "
                            + "cap-2-on-high-peak rule — see the veto doc's F6.",
                    new RatingBand(1, 3),
                    "copt-hill-15mar-overcast.json",
                    new RegressionBounds(new RatingBand(1, 3), null, 40, null, 55)),
            new SkyRatingEvalFixture(
                    "copt-hill-16mar-horizon-strip",
                    "Real day, ported from PromptRegressionTest#coptHill_16Mar2026_horizonStrip "
                            + "(input + observed band verbatim). Thin solar-horizon strip (far-field "
                            + "clears) under a high-cloud canvas — graded middling, not a washout, not "
                            + "spectacular. Fully augmented.",
                    new RatingBand(3, 4),
                    "copt-hill-16mar-horizon-strip.json",
                    new RegressionBounds(new RatingBand(3, 4), 25, null, null, null)),
            new SkyRatingEvalFixture(
                    "st-marys-7apr-clear-sky-cap",
                    "Real day, ported from PromptRegressionTest#stMarysLighthouse_7Apr2026_sunrise_"
                            + "clearSkyNoCanvas (input + observed band verbatim). A flawless clear dawn "
                            + "with no canvas — clean light but no subject in the sky, observed 3★. Guards "
                            + "the clearing-to-bald-blue failure mode. Coastal (tide).",
                    RatingBand.atMost(3),
                    "st-marys-7apr-clear-sky-cap.json",
                    new RegressionBounds(RatingBand.atMost(3), null, 40, null, null)),
            new SkyRatingEvalFixture(
                    "middling-hazy-mixed",
                    "Hand-authored middling sunset (the one synthetic fixture, kept for low-middle "
                            + "coverage no real day supplies): moderate mixed cloud, modest canvas, "
                            + "slightly hazy air. Proves a graded (non-bimodal) response — the scorer "
                            + "can return the middle of the range.",
                    new RatingBand(2, 3),
                    "middling-hazy-mixed.json"),
            new SkyRatingEvalFixture(
                    "far-corridor-blanket-canvas",
                    "Hand-authored, and the ONLY fixture that fires the FAR CORRIDOR ALSO CLOUDY "
                            + "label: solar horizon low 70% with the far reading still 62% (both "
                            + "arms over 50, drop 8pp, so not a THIN STRIP), under a 65%/60% "
                            + "mid-high canvas. This is the shape the blanket-precision cut "
                            + "measured at 53.6% false, and until it existed the suite had zero "
                            + "coverage of the case the 2026-08-18 blanket rewording exists to "
                            + "change. Band {1,2} assigned by Chris from the paired pre/post "
                            + "measurement of 2026-08-18, not from a prior expectation: the old "
                            + "prompt's EXTENSIVE BLANKET label pinned it to 1 on 8/8 runs, and "
                            + "the reworded label produced 1-2 (five 1s, three 2s) — the whole "
                            + "post-change distribution sits inside the band. The near gate is "
                            + "70%, above the 60% blocked line, so the label may neither escalate "
                            + "nor relieve here: a lift to 3 would be the same leak "
                            + "copt-hill-5mar-washout caught, which is what this fixture watches "
                            + "for.",
                    RatingBand.atMost(2),
                    "far-corridor-blanket-canvas.json"),
            new SkyRatingEvalFixture(
                    "low-hauxley-4oct-worth-going",
                    "Real day, ported from PromptRegressionTest#lowHauxley_4Oct2026_sunrise_"
                            + "clearHorizonHighCanvas_worthGoing (input + observed band verbatim; "
                            + "production forecast_evaluation id 86677). Clear solar horizon (0% low) "
                            + "under a high-cloud canvas (100% high) — Chris photographed it and "
                            + "called it worth going — better than a 3 'maybe', not spectacular — so "
                            + "the band is exactly {4}. Coastal "
                            + "(tide) — exercises CoastalPromptBuilder. Restores strong-side "
                            + "coverage: a model that under-rates a good morning fails this fixture.",
                    RatingBand.exactly(4),
                    "low-hauxley-4oct-worth-going.json",
                    new RegressionBounds(RatingBand.exactly(4), 55, 85, 55, null)),
            new SkyRatingEvalFixture(
                    "steel-rigg-24oct-worth-going",
                    "Real day, ported from PromptRegressionTest#steelRigg_24Oct2026_sunrise_"
                            + "clearSolarHorizonHighCanvas_worthGoing (input + observed band verbatim; "
                            + "production forecast_evaluation id 119939). Clear solar horizon (0% low, "
                            + "0% mid) under a high-cloud canvas (87% high) — Chris photographed it "
                            + "and called it worth going, a solid 4, so the band is exactly {4}. "
                            + "Inland (no tide) — the plain prompt path. Restores strong-side "
                            + "coverage: a model that under-rates a good morning fails this fixture.",
                    RatingBand.exactly(4),
                    "steel-rigg-24oct-worth-going.json",
                    new RegressionBounds(RatingBand.exactly(4), 60, 90, null, null)),
            new SkyRatingEvalFixture(
                    "copt-hill-2dec-cloudless",
                    "Real day, captured from production (forecast_evaluation id 199369: Sonnet 5.5, "
                            + "batch near-term run of 2026-12-02 13:23 UTC, T+0; the stored user message, "
                            + "pinned by CoptHillCloudlessPromptFidelityTest). Copt Hill, sunset on "
                            + "2 December 2026 under a completely cloudless sky (0% low / mid / high at the "
                            + "observer point; 4% high at the solar horizon, nothing opposite). Production "
                            + "rated it 3★ with fiery 30 and golden 68. Chris watched it and rated it 2★: "
                            + "no colour, a clean yellow-orange fade. That gap is the error the 2026-12-02 "
                            + "clear-sky rule fixes, and this fixture pins the rule: a cloudless sky scores "
                            + "fiery 5-15 and rates 2 (3 only when golden_hour is 80 or more), so the band "
                            + "is exactly {2} and fiery is capped at 19 to leave a little room above the "
                            + "prompt's 5-15. Inland (no tide) — the plain prompt path.",
                    RatingBand.exactly(2),
                    "copt-hill-2dec-cloudless.json",
                    new RegressionBounds(RatingBand.exactly(2), null, 19, null, null)));

    /** Separator of the fixture names stored on a subset run. Fixture names are kebab-case, never contain it. */
    public static final String NAME_SEPARATOR = ",";

    private SkyRatingEvalFixtures() {
    }

    /**
     * Resolves fixture names to fixtures, in {@link #ALL} order, de-duplicated.
     *
     * @param names the requested names (not empty)
     * @return the matching fixtures
     * @throws IllegalArgumentException if the list is null or empty, or any name is not a registered fixture
     */
    public static List<SkyRatingEvalFixture> select(List<String> names) {
        if (names == null || names.isEmpty()) {
            throw new IllegalArgumentException("fixtureNames must name at least one fixture, or be omitted for all");
        }
        Set<String> wanted = new LinkedHashSet<>(names);
        List<String> unknown = wanted.stream()
                .filter(n -> ALL.stream().noneMatch(f -> f.name().equals(n))).toList();
        if (!unknown.isEmpty()) {
            throw new IllegalArgumentException("Unknown fixture name(s): " + unknown);
        }
        return ALL.stream().filter(f -> wanted.contains(f.name())).toList();
    }

    /**
     * The fixtures a run scored, from its stored comma-separated subset.
     *
     * @param fixtureNames the run's {@code fixture_names} value, or null/blank for every fixture
     * @return the run's fixtures in {@link #ALL} order; names no longer registered are dropped
     */
    public static List<SkyRatingEvalFixture> forStoredNames(String fixtureNames) {
        if (fixtureNames == null || fixtureNames.isBlank()) {
            return ALL;
        }
        Set<String> wanted = Set.of(fixtureNames.split(NAME_SEPARATOR));
        return ALL.stream().filter(f -> wanted.contains(f.name())).toList();
    }

    /**
     * Builds the fixture-loading {@link ObjectMapper} — Jackson 2 + {@link JavaTimeModule}, with
     * unknown properties ignored. Matches the production replay engine so captured-real exports
     * deserialise faithfully.
     *
     * @return a configured mapper
     */
    public static ObjectMapper fixtureMapper() {
        return new ObjectMapper()
                .registerModule(new JavaTimeModule())
                .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
    }

    /**
     * Loads a fixture's frozen JSON into a fully-augmented {@link AtmosphericData}.
     *
     * @param fixture the fixture to load
     * @return the deserialised atmospheric data
     * @throws IllegalStateException if the resource is missing
     * @throws UncheckedIOException  if the JSON cannot be parsed
     */
    public static AtmosphericData load(SkyRatingEvalFixture fixture) {
        String path = FIXTURE_ROOT + fixture.resource();
        try (InputStream in = SkyRatingEvalFixtures.class.getResourceAsStream(path)) {
            if (in == null) {
                throw new IllegalStateException("Eval fixture resource not found on classpath: " + path);
            }
            return fixtureMapper().readValue(in, AtmosphericData.class);
        } catch (java.io.IOException e) {
            throw new UncheckedIOException("Failed to parse eval fixture: " + path, e);
        }
    }
}
