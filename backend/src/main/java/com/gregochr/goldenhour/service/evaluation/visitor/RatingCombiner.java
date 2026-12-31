package com.gregochr.goldenhour.service.evaluation.visitor;

import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationEntity;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Optional;
import java.util.OptionalInt;

/**
 * Combines the scores of the {@link Visitor}s that apply to a location into a single star
 * rating by plain averaging.
 *
 * <p><b>Plain average, no weakest-link, no veto.</b> The combined rating is the arithmetic
 * mean of the scores of the visitors whose {@link Visitor#appliesTo} is {@code true} and which
 * returned a value, rounded to the nearest integer. A {@code 5}-tide + {@code 1}-sky pair
 * averages to {@code 3} before the tide clamp below applies (and is then clamped to {@code 1}).
 *
 * <p><b>v2.13.2 reality.</b> Two visitors exist: {@link SkyVisitor} (always applies) and
 * {@code TideVisitor} (applies to tidal locations). Inland: the average is over the single sky
 * score and equals it exactly. Coastal: the sky and tide scores are averaged, half-up, and then
 * clamped by the tide rule below: a 5★ sky + 1★ misaligned tide combines to 4★, a 3★ sky + 4★
 * aligned tide stays 3★, a 4★ sky + a spring/king tide on the light (5) lifts to 5★.
 *
 * <p><b>The tide only embellishes a good sky</b> ({@code docs/engineering/tide-lift-plan.md}).
 * When the rating peers are exactly a sky score and a tide score and the sky is a valid 1-5
 * rating, the rounded average is clamped to {@code [lower, upper]}: {@code lower} is
 * {@code max(1, sky - 1)} (a badly timed tide costs at most one star) and {@code upper} is
 * {@code sky + 1} only when the sky is already {@link #GOOD_SKY_FOR_TIDE_LIFT} or better and the
 * tide scores {@link #SPRING_OR_KING_TIDE_SCORE} (spring or king tide timed to the light),
 * otherwise {@code sky} (the tide never raises the star). The clamp does not apply to any other
 * peer set (woodland, inland sky-only).
 *
 * <p><b>No gate, no weakest-link, no message/state.</b> Apart from that clamp the combiner is plain
 * arithmetic. The result handler — not this class — owns the sky-not-forecast substitution and
 * the triage state. Crucially, the handler branches out on a sky-empty location <em>before</em>
 * calling the combiner, so the combiner never runs with an absent sky score; it therefore needs
 * no "tide-alone forbidden" rule (a coastal sky-empty location can never reach here and average
 * tide alone).
 *
 * <p><b>Empty case.</b> If no visitor applies, or every applied visitor returned
 * {@link OptionalInt#empty()}, the combined rating is {@code null}. Because {@link SkyVisitor}
 * always applies and the handler only calls combine with a present sky rating, in practice the
 * null path is unreachable from the forecast handler — it remains as a defensive contract.
 */
@Component
public class RatingCombiner {

    /** The most stars the tide may drag the combined rating below the sky score (floor 1). */
    static final int MAX_TIDE_DRAG = 1;

    /** The sky score at or above which a spring/king tide may lift the star one above the sky. */
    static final int GOOD_SKY_FOR_TIDE_LIFT = 4;

    /**
     * The tide score meaning a spring or king tide timed to the light; mirrors
     * {@code TideVisitor}'s private {@code SCORE_KING_OR_SPRING_ALIGNED}.
     */
    static final int SPRING_OR_KING_TIDE_SCORE = 5;

    private static final int MIN_SCORE = 1;
    private static final int MAX_SCORE = 5;

    private final List<Visitor> visitors;

    /**
     * Constructs the combiner with all registered visitors.
     *
     * @param visitors every {@link Visitor} bean (v2.13.1: just {@link SkyVisitor})
     */
    public RatingCombiner(List<Visitor> visitors) {
        this.visitors = List.copyOf(visitors);
    }

    /**
     * The combiner's full result: the averaged star {@code rating} (the serving-path product,
     * unchanged) plus the per-visitor {@link ComponentScore}s it was averaged from. The
     * components are exposed for the Pass 2 dual-write to {@code forecast_score}; callers that
     * want only the headline rating read {@link #rating()} and get the identical value the
     * combiner has always produced.
     *
     * @param rating     the averaged 1–5 rating, or {@code null} when no applicable visitor
     *                   produced a score (preserving today's null-rating behaviour)
     * @param components the applied visitors' component scores, in registration order; empty
     *                   when {@code rating} is {@code null}
     */
    public record CombinedRating(Integer rating, List<ComponentScore> components) {
    }

    /**
     * Combines the applicable visitors' scores for a location into a star rating, exposing the
     * component scores it averaged.
     *
     * <p>The {@code rating} is the half-up rounded mean of the applied scores, except that
     * a sky + tide pair is clamped by the tide rule in the class Javadoc.
     *
     * @param location the location under evaluation
     * @param context  the inputs the visitors read (sky evaluation + re-derived tide context)
     * @return the combined rating and its component scores
     */
    public CombinedRating combine(LocationEntity location, VisitorContext context) {
        List<ComponentScore> components = visitors.stream()
                .filter(v -> v.appliesTo(location))
                .map(v -> toComponent(location, context, v))
                .filter(Optional::isPresent)
                .map(Optional::get)
                .toList();
        if (components.isEmpty()) {
            return new CombinedRating(null, List.of());
        }
        double average = components.stream()
                .mapToInt(ComponentScore::score)
                .average()
                .orElseThrow();
        int rating = (int) Math.round(average);
        return new CombinedRating(clampTideEffect(components, rating), components);
    }

    /**
     * Clamps the rounded rating to the tide rule (see class Javadoc), only when the peers are
     * exactly one SKY and one TIDAL component and the sky score is a valid 1-5 rating.
     */
    private static int clampTideEffect(List<ComponentScore> peers, int rating) {
        if (peers.size() != 2) {
            return rating;
        }
        OptionalInt sky = scoreOf(peers, ForecastType.SKY);
        OptionalInt tide = scoreOf(peers, ForecastType.TIDAL);
        if (sky.isEmpty() || tide.isEmpty()) {
            return rating;
        }
        int skyScore = sky.getAsInt();
        if (skyScore < MIN_SCORE || skyScore > MAX_SCORE) {
            return rating;
        }
        int lower = Math.max(MIN_SCORE, skyScore - MAX_TIDE_DRAG);
        boolean lifts = skyScore >= GOOD_SKY_FOR_TIDE_LIFT
                && tide.getAsInt() == SPRING_OR_KING_TIDE_SCORE;
        int upper = lifts ? Math.min(MAX_SCORE, skyScore + 1) : skyScore;
        return Math.min(upper, Math.max(lower, rating));
    }

    private static OptionalInt scoreOf(List<ComponentScore> peers, ForecastType type) {
        return peers.stream()
                .filter(c -> c.type() == type)
                .mapToInt(ComponentScore::score)
                .findFirst();
    }

    /**
     * Resolves one applied visitor's component score, pairing its 1–5 value with its type and
     * authored clause. Empty when the visitor abstained ({@link OptionalInt#empty()}).
     */
    private Optional<ComponentScore> toComponent(LocationEntity location, VisitorContext context,
            Visitor visitor) {
        OptionalInt score = visitor.evaluate(location, context);
        if (score.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new ComponentScore(
                visitor.type(), score.getAsInt(),
                visitor.summary(location, context).orElse(null)));
    }

    /**
     * Returns the visitors that apply to the given location. Exposed for tests that assert the
     * applied set (e.g. that exactly one visitor applies to an inland location today).
     *
     * @param location the location to test
     * @return the applicable visitors, in registration order
     */
    List<Visitor> appliedVisitors(LocationEntity location) {
        return visitors.stream().filter(v -> v.appliesTo(location)).toList();
    }
}
