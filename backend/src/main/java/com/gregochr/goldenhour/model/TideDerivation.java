package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideStatisticalSize;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * The single, complete set of tide facts derived for one coastal location at one solar event.
 *
 * <p>This is the one return type of {@link com.gregochr.goldenhour.service.TideFactDeriver} — the
 * single seam through which all tide-fact derivation flows. Both consumers adapt their own existing
 * presentation type from this record: the scoring path maps it to {@link TideSnapshot} (collapsing
 * the two statistical booleans into {@link #statisticalSize()}), and the hot-topic / briefing path
 * maps it to {@code BriefingSlotTideFacts.TideResult} (applying its own high-tide alignment gate
 * around the two booleans). Neither consumer derives tide facts itself.
 *
 * <p>The two statistical signals are carried as <em>independent raw booleans</em> rather than as the
 * collapsed {@link TideStatisticalSize} enum, because the briefing path needs both flags
 * independently and the enum's P95-first collapse is only lossless when {@code p95 >=
 * springThreshold} — which is not guaranteed. Carrying both booleans makes both consumers'
 * reconstructions exact regardless of threshold ordering.
 *
 * <p>{@code widenedAligned} is the second alignment flag the scoring path's {@code TideContext}
 * needs (its 3★ "imperfect but workable tide" band). It is derived from the <em>same</em> fetched
 * tide curve as {@code tideAligned} — only the ± window differs — so it is produced here in the one
 * seam rather than by a second fetch. The briefing path simply ignores it.
 *
 * @param tideState                  tide state at the solar event
 * @param nextHighTideTime           time of the next high tide
 * @param nextHighTideHeightMetres   height of the next high tide, or {@code null} if unavailable
 * @param nextLowTideTime            time of the next low tide
 * @param nextLowTideHeightMetres    height of the next low tide, or {@code null} if unavailable
 * @param tideAligned                whether the tide aligns with the location's preference within
 *                                   the tight golden/blue-hour window
 * @param widenedAligned             whether the tide aligns within the tight window widened by 60
 *                                   minutes each edge (the scoring 3★ band); the briefing path
 *                                   ignores this
 * @param nearestHighTideTime        time of the nearest high tide to the solar event
 * @param nearestLowTideTime         time of the nearest low tide to the solar event
 * @param lunarTideType              lunar classification (king / spring / regular) for the date
 * @param lunarPhase                 moon phase name for the date
 * @param moonAtPerigee              whether the moon is at perigee on the date, or {@code null}
 * @param heightAboveP95             true if the next high tide exceeds the historical P95 height
 *                                   (the king-tide statistical signal)
 * @param heightAboveSpringThreshold true if the next high tide exceeds the spring-tide threshold
 *                                   (the spring-tide statistical signal)
 * @param springTideThresholdMetres  the location's spring-tide height threshold (125% of avg high),
 *                                   or {@code null} when historical stats are unavailable; the
 *                                   baseline for the king-tide "+X m over spring" anomaly fact
 * @param avgRangeMetres             the location's average tidal range (avgHigh - avgLow), or
 *                                   {@code null} when stats are unavailable; the baseline for the
 *                                   spring-tide range anomaly fact
 * @param tideAlignmentQuality       how well-centred the water is in the wanted state at the
 *                                   light, on the same time axis {@link #tideAligned} is decided
 *                                   on — 0.0 at the edge of the tight alignment window, 1.0 dead
 *                                   centre. {@code null} unless {@link #tideAligned}: an unaligned
 *                                   slot has no "how well" to report. When more than one wanted
 *                                   state is aligned, the best of them. Never derived from level
 *                                   or height (CLAUDE.md's two-tide-axes rule)
 * @param tideMatch                  how close the event is to the nearest water the location wants,
 *                                   0 to 100 on a cosine over minutes: 100 on the water, 0 at or
 *                                   beyond 186 minutes. 100 for a location that wants every state.
 *                                   {@code null} when no wanted water has a usable time. Timing
 *                                   only (never height, level, size or lunar), and <em>not</em>
 *                                   gated on {@link #tideAligned}
 * @param tideGood                   {@link #tideAligned}, or a {@link #waterLevelRank} of at most
 *                                   25
 * @param waterLevelRank             percentage of the place's past year of sunrise and sunset water
 *                                   levels at or above this one (high water wanted) or at or below
 *                                   it (low water wanted); {@code null} unless exactly one of the
 *                                   two is wanted, or when it cannot be ranked. A size at this
 *                                   moment: never feeds king, spring or hot topics
 */
public record TideDerivation(
        TideState tideState,
        LocalDateTime nextHighTideTime,
        BigDecimal nextHighTideHeightMetres,
        LocalDateTime nextLowTideTime,
        BigDecimal nextLowTideHeightMetres,
        boolean tideAligned,
        boolean widenedAligned,
        LocalDateTime nearestHighTideTime,
        LocalDateTime nearestLowTideTime,
        LunarTideType lunarTideType,
        String lunarPhase,
        Boolean moonAtPerigee,
        boolean heightAboveP95,
        boolean heightAboveSpringThreshold,
        BigDecimal springTideThresholdMetres,
        BigDecimal avgRangeMetres,
        Double tideAlignmentQuality,
        Integer tideMatch,
        boolean tideGood,
        Double waterLevelRank) {

    /**
     * Legacy 18-field constructor, retained so the call sites that predate {@link #tideGood} keep
     * compiling unchanged. With no rank, {@code tideGood} is {@code tideAligned}.
     *
     * @param tideState                  tide state at the solar event
     * @param nextHighTideTime           time of the next high tide
     * @param nextHighTideHeightMetres   height of the next high tide, or {@code null}
     * @param nextLowTideTime            time of the next low tide
     * @param nextLowTideHeightMetres    height of the next low tide, or {@code null}
     * @param tideAligned                whether the tide aligns within the tight window
     * @param widenedAligned             whether the tide aligns within the widened window
     * @param nearestHighTideTime        time of the nearest high tide to the solar event
     * @param nearestLowTideTime         time of the nearest low tide to the solar event
     * @param lunarTideType              lunar classification for the date
     * @param lunarPhase                 moon phase name for the date
     * @param moonAtPerigee              whether the moon is at perigee, or {@code null}
     * @param heightAboveP95             true if the next high tide exceeds the historical P95
     * @param heightAboveSpringThreshold true if the next high tide exceeds the spring threshold
     * @param springTideThresholdMetres  the location's spring-tide height threshold, or
     *                                   {@code null}
     * @param avgRangeMetres             the location's average tidal range, or {@code null}
     * @param tideAlignmentQuality       the alignment quality, or {@code null}
     * @param tideMatch                  the tide match, or {@code null}
     */
    public TideDerivation(TideState tideState, LocalDateTime nextHighTideTime,
            BigDecimal nextHighTideHeightMetres, LocalDateTime nextLowTideTime,
            BigDecimal nextLowTideHeightMetres, boolean tideAligned, boolean widenedAligned,
            LocalDateTime nearestHighTideTime, LocalDateTime nearestLowTideTime,
            LunarTideType lunarTideType, String lunarPhase, Boolean moonAtPerigee,
            boolean heightAboveP95, boolean heightAboveSpringThreshold,
            BigDecimal springTideThresholdMetres, BigDecimal avgRangeMetres,
            Double tideAlignmentQuality, Integer tideMatch) {
        this(tideState, nextHighTideTime, nextHighTideHeightMetres, nextLowTideTime,
                nextLowTideHeightMetres, tideAligned, widenedAligned, nearestHighTideTime,
                nearestLowTideTime, lunarTideType, lunarPhase, moonAtPerigee, heightAboveP95,
                heightAboveSpringThreshold, springTideThresholdMetres, avgRangeMetres,
                tideAlignmentQuality, tideMatch, tideAligned, null);
    }

    /**
     * Legacy 16-field constructor, retained so the existing call sites (mostly tests) that
     * predate {@link #tideAlignmentQuality} keep compiling unchanged. Defaults the new field to
     * {@code null} — "not computed here", the same fail-soft convention
     * {@link BriefingSlot.TideInfo#NONE} uses elsewhere on this record's sibling.
     *
     * @param tideState                  tide state at the solar event
     * @param nextHighTideTime           time of the next high tide
     * @param nextHighTideHeightMetres   height of the next high tide, or {@code null}
     * @param nextLowTideTime            time of the next low tide
     * @param nextLowTideHeightMetres    height of the next low tide, or {@code null}
     * @param tideAligned                whether the tide aligns within the tight window
     * @param widenedAligned             whether the tide aligns within the widened window
     * @param nearestHighTideTime        time of the nearest high tide to the solar event
     * @param nearestLowTideTime         time of the nearest low tide to the solar event
     * @param lunarTideType              lunar classification for the date
     * @param lunarPhase                 moon phase name for the date
     * @param moonAtPerigee              whether the moon is at perigee, or {@code null}
     * @param heightAboveP95             true if the next high tide exceeds the historical P95
     * @param heightAboveSpringThreshold true if the next high tide exceeds the spring threshold
     * @param springTideThresholdMetres  the location's spring-tide height threshold, or
     *                                   {@code null}
     * @param avgRangeMetres             the location's average tidal range, or {@code null}
     */
    public TideDerivation(TideState tideState, LocalDateTime nextHighTideTime,
            BigDecimal nextHighTideHeightMetres, LocalDateTime nextLowTideTime,
            BigDecimal nextLowTideHeightMetres, boolean tideAligned, boolean widenedAligned,
            LocalDateTime nearestHighTideTime, LocalDateTime nearestLowTideTime,
            LunarTideType lunarTideType, String lunarPhase, Boolean moonAtPerigee,
            boolean heightAboveP95, boolean heightAboveSpringThreshold,
            BigDecimal springTideThresholdMetres, BigDecimal avgRangeMetres) {
        this(tideState, nextHighTideTime, nextHighTideHeightMetres, nextLowTideTime,
                nextLowTideHeightMetres, tideAligned, widenedAligned, nearestHighTideTime,
                nearestLowTideTime, lunarTideType, lunarPhase, moonAtPerigee, heightAboveP95,
                heightAboveSpringThreshold, springTideThresholdMetres, avgRangeMetres, null, null);
    }

    /**
     * Legacy 17-field constructor, retained so the call sites that predate {@link #tideMatch} keep
     * compiling unchanged. Defaults the new field to {@code null}, "not computed here".
     *
     * @param tideState                  tide state at the solar event
     * @param nextHighTideTime           time of the next high tide
     * @param nextHighTideHeightMetres   height of the next high tide, or {@code null}
     * @param nextLowTideTime            time of the next low tide
     * @param nextLowTideHeightMetres    height of the next low tide, or {@code null}
     * @param tideAligned                whether the tide aligns within the tight window
     * @param widenedAligned             whether the tide aligns within the widened window
     * @param nearestHighTideTime        time of the nearest high tide to the solar event
     * @param nearestLowTideTime         time of the nearest low tide to the solar event
     * @param lunarTideType              lunar classification for the date
     * @param lunarPhase                 moon phase name for the date
     * @param moonAtPerigee              whether the moon is at perigee, or {@code null}
     * @param heightAboveP95             true if the next high tide exceeds the historical P95
     * @param heightAboveSpringThreshold true if the next high tide exceeds the spring threshold
     * @param springTideThresholdMetres  the location's spring-tide height threshold, or
     *                                   {@code null}
     * @param avgRangeMetres             the location's average tidal range, or {@code null}
     * @param tideAlignmentQuality       the alignment quality, or {@code null}
     */
    public TideDerivation(TideState tideState, LocalDateTime nextHighTideTime,
            BigDecimal nextHighTideHeightMetres, LocalDateTime nextLowTideTime,
            BigDecimal nextLowTideHeightMetres, boolean tideAligned, boolean widenedAligned,
            LocalDateTime nearestHighTideTime, LocalDateTime nearestLowTideTime,
            LunarTideType lunarTideType, String lunarPhase, Boolean moonAtPerigee,
            boolean heightAboveP95, boolean heightAboveSpringThreshold,
            BigDecimal springTideThresholdMetres, BigDecimal avgRangeMetres,
            Double tideAlignmentQuality) {
        this(tideState, nextHighTideTime, nextHighTideHeightMetres, nextLowTideTime,
                nextLowTideHeightMetres, tideAligned, widenedAligned, nearestHighTideTime,
                nearestLowTideTime, lunarTideType, lunarPhase, moonAtPerigee, heightAboveP95,
                heightAboveSpringThreshold, springTideThresholdMetres, avgRangeMetres,
                tideAlignmentQuality, null);
    }

    /**
     * Collapses the two independent statistical booleans into the scoring path's
     * {@link TideStatisticalSize} enum, P95 taking priority — exactly mirroring the historical
     * {@code ForecastDataAugmentor.classifyStatisticalSize} logic.
     *
     * @return {@link TideStatisticalSize#EXTRA_EXTRA_HIGH} if above P95,
     *     {@link TideStatisticalSize#EXTRA_HIGH} if above the spring threshold (but not P95),
     *     or {@code null} if neither
     */
    public TideStatisticalSize statisticalSize() {
        if (heightAboveP95) {
            return TideStatisticalSize.EXTRA_EXTRA_HIGH;
        }
        if (heightAboveSpringThreshold) {
            return TideStatisticalSize.EXTRA_HIGH;
        }
        return null;
    }
}
