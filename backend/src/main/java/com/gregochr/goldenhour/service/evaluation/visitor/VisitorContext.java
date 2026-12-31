package com.gregochr.goldenhour.service.evaluation.visitor;

import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TideContext;
import com.gregochr.goldenhour.model.WoodlandEvaluation;

/**
 * The inputs a {@link Visitor} reads to produce its score, threaded through
 * {@link RatingCombiner#combine}.
 *
 * <p>Introduced in v2.13.2 when a second visitor ({@code TideVisitor}) joined {@code SkyVisitor}.
 * Each visitor reads only the slice it needs: {@code SkyVisitor} reads {@link #evaluation()};
 * {@code TideVisitor} reads {@link #tide()}; {@code WoodlandVisitor} reads {@link #woodland()}.
 * The sky {@link #evaluation()} is {@code null} for a canopy slot, which makes no sky call, so
 * visitors that read the sky slice must tolerate that and abstain.
 *
 * @param evaluation the already-produced Claude sky evaluation, or {@code null} when the slot was
 *                   not scored for sky (a woodland-only evaluation)
 * @param tide       the re-derived tide context for a coastal location, or {@code null} when the
 *                   location is inland or its tide could not be derived (a data gap). A
 *                   {@code null} here means a tide visitor abstains — it does not penalise.
 * @param woodland   the woodland evaluation for a canopy site, or {@code null}
 */
public record VisitorContext(SunsetEvaluation evaluation, TideContext tide,
                             WoodlandEvaluation woodland) {

    /**
     * Convenience constructor for the sky+tide case (no woodland slice).
     *
     * @param evaluation the sky evaluation (may be null)
     * @param tide       the re-derived tide context, or null
     */
    public VisitorContext(SunsetEvaluation evaluation, TideContext tide) {
        this(evaluation, tide, null);
    }
}
