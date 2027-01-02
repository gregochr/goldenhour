package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.MistPotential;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.LocalDate;

/**
 * Cuts a 4 or 5 star sky to 3 when both of Claude's scores are Weak
 * (docs/engineering/weak-scores-cap-plan.md). Never raises a star.
 *
 * <p>Exempt: a star the foreground earned rather than the sky. That is read from the calculators' own values
 * in {@code slot_atmosphere}, never from Claude's echo: an inversion score of
 * {@link #INVERSION_EXEMPT_SCORE} or more, or a sunrise at a {@code mist_prone} place with mist
 * {@code LIKELY}. No row means no exemption.
 */
@Component
public class WeakScoresCap {

    private static final Logger LOG = LoggerFactory.getLogger(WeakScoresCap.class);

    /**
     * A score below this reads Weak. The client's twin is {@code scoreWord} in
     * {@code frontend/src/utils/verdictWord.js}; nothing fails across the two, so change them together.
     */
    static final int WEAK_BELOW = 55;

    /** The sky rating a capped result is given. */
    static final int CAPPED_RATING = 3;

    /** The lowest sky rating the cap acts on. */
    static final int LOWEST_CAPPED_FROM = 4;

    /** The highest sky rating Claude may give; anything above is left for the rating validator to reject. */
    static final int HIGHEST_RATING = 5;

    /** The inversion score at which the prompt shows the inversion block, and at which the cap steps aside. */
    static final double INVERSION_EXEMPT_SCORE = 7.0;

    private final WeakScoresCapProperties properties;
    private final SlotAtmosphereRepository slotAtmosphereRepository;

    /**
     * Constructs the cap.
     *
     * @param properties               the on/off switch
     * @param slotAtmosphereRepository the calculators' readings, for the mist and inversion exemptions
     */
    public WeakScoresCap(WeakScoresCapProperties properties,
            SlotAtmosphereRepository slotAtmosphereRepository) {
        this.properties = properties;
        this.slotAtmosphereRepository = slotAtmosphereRepository;
    }

    /**
     * Applies the cap to one parsed evaluation.
     *
     * <p>A capped evaluation also loses its headline, which was written to sell a 4 or 5 star sky.
     * A slot whose readings cannot be read is left as Claude rated it, so one bad read never loses a result.
     *
     * @param location the place evaluated
     * @param date     the evaluation date
     * @param event    SUNRISE or SUNSET
     * @param eval     Claude's parsed evaluation
     * @return {@code eval} itself when not capped, otherwise a copy rated {@value #CAPPED_RATING} with no headline
     */
    public SunsetEvaluation apply(LocationEntity location, LocalDate date, TargetType event,
            SunsetEvaluation eval) {
        if (!properties.isEnabled()
                || !bothWeak(eval.rating(), eval.fierySkyPotential(), eval.goldenHourPotential())
                || isExempt(location, date, event)) {
            return eval;
        }
        LOG.info("[WEAK SCORES CAP] {} {} {}: sky {} -> {} (red sky {}, golden hour {})",
                location.getName(), date, event, eval.rating(), CAPPED_RATING,
                eval.fierySkyPotential(), eval.goldenHourPotential());
        return eval.withRating(CAPPED_RATING).withHeadline(null);
    }

    /**
     * Whether the star and scores clash: a 4 or 5 star with both scores present and Weak.
     *
     * @param rating     Claude's sky rating, or null
     * @param fierySky   Red Sky score (0-100), or null
     * @param goldenHour Golden Hour score (0-100), or null
     * @return true when the threshold rule is met
     */
    static boolean bothWeak(Integer rating, Integer fierySky, Integer goldenHour) {
        return rating != null && rating >= LOWEST_CAPPED_FROM && rating <= HIGHEST_RATING
                && fierySky != null && fierySky < WEAK_BELOW
                && goldenHour != null && goldenHour < WEAK_BELOW;
    }

    /** Whether the slot keeps its star: true also when the readings cannot be read. */
    private boolean isExempt(LocationEntity location, LocalDate date, TargetType event) {
        try {
            return slotAtmosphereRepository
                    .findByLocationIdAndEvaluationDateAndEventType(location.getId(), date, event)
                    .map(row -> foregroundEarnsIt(row, location, event))
                    .orElse(false);
        } catch (RuntimeException e) {
            LOG.warn("[WEAK SCORES CAP] slot_atmosphere read failed for {} {} {}; not capping: {}",
                    location.getName(), date, event, e.getMessage(), e);
            return true;
        }
    }

    private static boolean foregroundEarnsIt(SlotAtmosphereEntity row, LocationEntity location,
            TargetType event) {
        Double inversion = row.getInversionScore();
        if (inversion != null && inversion >= INVERSION_EXEMPT_SCORE) {
            return true;
        }
        return location.isMistProne() && event == TargetType.SUNRISE
                && MistPotential.LIKELY.name().equals(row.getMistPotential());
    }
}
