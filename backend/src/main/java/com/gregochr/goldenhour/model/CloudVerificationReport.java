package com.gregochr.goldenhour.model;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * How well past forecasts' cloud claims matched the cloud that was actually analysed.
 *
 * <p>The counterpart to {@link CalibrationReport} that needs no human. Where the calibration gate
 * scores predicted stars against a photographer's recorded rating, this scores predicted
 * <em>cloud</em> against reanalysis — so it works retroactively over every evaluation already in
 * the database.
 *
 * <p><strong>Read the separations, not the absolute numbers.</strong> The reanalysis baseline sits
 * systematically below the forecast model — measured at ~15pp at the observer and ~25pp at the
 * horizon, and flat across forecast horizons, which is a model offset rather than forecast error.
 * Any single bucket's mean therefore carries that offset. Differences between buckets do not,
 * because it applies to all of them equally.
 *
 * <p>The buckets are chosen to answer the specific open questions about the cloud-approach veto:
 * <ul>
 *   <li>{@code vetoFired} vs {@code vetoNotFired} — when the veto forced a 1–2★, was the horizon
 *       really blocked? {@code gapActuallyOpen} inside {@code vetoFired} counts the skies it
 *       suppressed that were in fact clear.</li>
 *   <li>{@code vetoUncapped} vs {@code vetoCapped} — the D7 question. Below the 200 km cap the
 *       upwind sample is a genuine advection nowcast; at the cap it is not. If the veto only
 *       tracks reality in the uncapped subset, the cap is the dominant defect.</li>
 *   <li>{@code byWindSunAngle} — whether the observer-anchored upwind sample misfires when wind
 *       and sun are aligned, the regime where anchoring introduces a timing error.</li>
 *   <li>{@code byConeStructure} — the cone-aggregation question. The forecast collapses its three
 *       cone samples to a mean; these buckets measure how often the analysed horizon is a
 *       wall-with-gap (large spread) rather than a uniform deck, and whether the forecast's gap
 *       error grows exactly there.</li>
 *   <li>{@code byCorridor} — the canvas-height gate question. A high-cloud canvas is underlit
 *       through low cloud 206–432 km out, not the 113 km the gate reads; these buckets measure
 *       how often near and far corridor readings structurally diverge. The 226 km sample centres
 *       a 4 km mid canvas's corridor, so the {@code &midCanvas} variants measure that geometry
 *       directly, while the {@code &highCanvas} ones sit at the near edge of the cirrus corridor
 *       (centred ~319 km) and are proxy evidence.</li>
 *   <li>{@code byTriageCut} — the contamination question. Triage stands a slot down on the same
 *       solar-horizon reading before any prompt is built, so the veto and blocked buckets above
 *       are read partly over slots Claude never saw. These re-read both families over the members
 *       that could have been prompted.</li>
 *   <li>{@code byPromptable} — the same contamination question, asked properly. The triage cut
 *       reproduces only the first of {@code WeatherTriageEvaluator}'s three stand-down rules;
 *       these buckets also reproduce the precipitation and visibility rules, so a slot stood
 *       down for rain or fog under the horizon cut no longer counts as promptable. Read beside
 *       {@code byTriageCut}: the counts can only shrink relative to it, and any increase is a
 *       predicate bug rather than a finding.</li>
 * </ul>
 *
 * <p>Every bucket also carries the demotion's pre-registered post-deploy instrument: the rating
 * distribution over its {@link CloudVerificationBucket#ratedCount() rated} members. The wording
 * that shipped in #548/#549 predicted the {@code vetoFired} and {@code stripMissed} populations'
 * 1–2★ share would fall toward the demoted cap of 3, so a before/after pull across the deploy
 * date is two windowed reads of this same report, diffed on those two buckets' rating stats.</p>
 *
 * @param from            start of the verified window (inclusive)
 * @param to              end of the verified window (inclusive)
 * @param verifiedCount   evaluations verified in the window
 * @param overall         metrics across every verified pair
 * @param vetoFired       metrics where both veto triggers fired
 * @param vetoNotFired    metrics where they did not
 * @param vetoUncapped    veto-fired pairs whose upwind sample was below the 200 km cap
 * @param vetoCapped      veto-fired pairs whose upwind sample sat at the cap
 * @param byWindSunAngle  veto-fired pairs bucketed by wind-to-sun separation
 * @param byConeStructure all pairs bucketed by analysed cone spread (uniform / mixed / gapped)
 * @param byCorridor      all pairs bucketed by near-vs-far corridor divergence, with high- and
 *                        mid-canvas-dominant sub-buckets and, cut on the forecast band each prompt
 *                        rule branches on rather than on observed structure, {@code fcst*} ones
 * @param byTriageCut     the veto and blocked families re-read over the pairs whose forecast gap
 *                        sat at or below the triage cut — the population a prompt could have been
 *                        built for. Carries no scalar of its own: the under-cut veto separation is
 *                        the difference between its first two buckets' {@code meanObservedGapLow}
 * @param byPromptable    the veto, blocked and blanket families re-read over the pairs passing
 *                        all three of triage's stand-down rules, not just the cloud cut. Same
 *                        no-scalar rule: its veto separation is the difference between its first
 *                        two buckets' {@code meanObservedGapLow}
 * @param vetoSeparation  mean observed horizon cloud in {@code vetoFired} minus
 *                        {@code vetoNotFired}. Positive means vetoed slots really were cloudier,
 *                        i.e. the veto discriminates. Near zero means it fires on nothing real.
 * @param capSeparation   the same measure for {@code vetoUncapped} minus {@code vetoCapped}.
 *                        Positive means the veto only tracks reality below the 200 km cap — the
 *                        D7 signature.
 * @param blendUsed       the rows whose forecast low cloud was the four-model blend's; they are in no
 *                        other bucket above, though {@code verifiedCount} includes them
 * @param blendUsedByDaysAhead the same blended rows split by days ahead, nearest first; a day with none
 *                        is left out
 */
public record CloudVerificationReport(
        LocalDate from,
        LocalDate to,
        long verifiedCount,
        CloudVerificationBucket overall,
        CloudVerificationBucket vetoFired,
        CloudVerificationBucket vetoNotFired,
        CloudVerificationBucket vetoUncapped,
        CloudVerificationBucket vetoCapped,
        List<CloudVerificationBucket> byWindSunAngle,
        List<CloudVerificationBucket> byConeStructure,
        List<CloudVerificationBucket> byCorridor,
        List<CloudVerificationBucket> byTriageCut,
        List<CloudVerificationBucket> byPromptable,
        Double vetoSeparation,
        Double capSeparation,
        CloudVerificationBucket blendUsed,
        List<BlendDay> blendUsedByDaysAhead) {

    /**
     * The blended rows of one forecast horizon.
     *
     * @param daysAhead    days from the forecast to the event
     * @param overall      all of that day's blended rows
     * @param vetoFired    those where both veto triggers fired
     * @param vetoNotFired those where they did not
     * @param vetoUncapped veto-fired rows with the upwind sample below the 200 km cap
     * @param vetoCapped   veto-fired rows with the upwind sample at the cap
     */
    public record BlendDay(int daysAhead, CloudVerificationBucket overall, CloudVerificationBucket vetoFired,
            CloudVerificationBucket vetoNotFired, CloudVerificationBucket vetoUncapped,
            CloudVerificationBucket vetoCapped) {

        /**
         * Splits blended rows by days ahead, nearest first, each day cut as the veto is. Rows with no
         * horizon are left out.
         *
         * @param blended the rows that used the blend
         * @return one entry per day that has rows
         */
        public static List<BlendDay> split(List<CloudVerificationPair> blended) {
            Map<Integer, List<CloudVerificationPair>> byDay = blended.stream()
                    .filter(p -> p.daysAhead() != null)
                    .collect(Collectors.groupingBy(CloudVerificationPair::daysAhead, TreeMap::new,
                            Collectors.toList()));
            return byDay.entrySet().stream().map(day -> of(day.getKey(), day.getValue())).toList();
        }

        private static BlendDay of(int daysAhead, List<CloudVerificationPair> pairs) {
            List<CloudVerificationPair> fired = pairs.stream().filter(CloudVerificationPair::vetoFired).toList();
            return new BlendDay(daysAhead,
                    CloudVerificationBucket.of("ALL", pairs),
                    CloudVerificationBucket.of("VETO_FIRED", fired),
                    CloudVerificationBucket.of("VETO_NOT_FIRED",
                            pairs.stream().filter(p -> !p.vetoFired()).toList()),
                    CloudVerificationBucket.of("VETO_UNCAPPED",
                            fired.stream().filter(p -> !p.upwindCapped()).toList()),
                    CloudVerificationBucket.of("VETO_CAPPED",
                            fired.stream().filter(CloudVerificationPair::upwindCapped).toList()));
        }
    }

    /**
     * Compact constructor — defensive copies to satisfy SpotBugs EI_EXPOSE_REP.
     *
     * @param from            start of the window
     * @param to              end of the window
     * @param verifiedCount   evaluations verified
     * @param overall         overall metrics
     * @param vetoFired       veto-fired metrics
     * @param vetoNotFired    veto-not-fired metrics
     * @param vetoUncapped    uncapped veto-fired metrics
     * @param vetoCapped      capped veto-fired metrics
     * @param byWindSunAngle  per-alignment metrics
     * @param byConeStructure per-cone-spread metrics
     * @param byCorridor      per-corridor-divergence metrics
     * @param byTriageCut     under-the-triage-cut veto and blocked metrics
     * @param byPromptable    all-three-triage-rules veto, blocked and blanket metrics
     * @param vetoSeparation  fired-minus-not-fired observed cloud
     * @param capSeparation   uncapped-minus-capped observed cloud
     * @param blendUsed       metrics for the rows that used the low-cloud blend
     * @param blendUsedByDaysAhead the blended rows by days ahead
     */
    public CloudVerificationReport {
        byWindSunAngle = byWindSunAngle == null ? List.of() : List.copyOf(byWindSunAngle);
        byConeStructure = byConeStructure == null ? List.of() : List.copyOf(byConeStructure);
        byCorridor = byCorridor == null ? List.of() : List.copyOf(byCorridor);
        byTriageCut = byTriageCut == null ? List.of() : List.copyOf(byTriageCut);
        byPromptable = byPromptable == null ? List.of() : List.copyOf(byPromptable);
        blendUsedByDaysAhead = blendUsedByDaysAhead == null ? List.of() : List.copyOf(blendUsedByDaysAhead);
    }
}
