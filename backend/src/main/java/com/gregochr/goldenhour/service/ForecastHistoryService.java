package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.State;
import com.gregochr.goldenhour.model.LocationEvaluationView;
import com.gregochr.goldenhour.model.StabilitySkip;
import com.gregochr.goldenhour.model.TriageReason;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.ForecastRunDispositionRepository;
import com.gregochr.goldenhour.service.AsOfEventResolver.AsOfEvent;
import com.gregochr.goldenhour.service.ForecastHistoryBuilder.Served;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Objects;

/**
 * Reads how one slot's forecast has moved. Read only: it never causes a forecast.
 *
 * <p>What the card shows is taken from the serve paths themselves, never re-decided here:
 * {@link EvaluationViewService#forLocation} for a slot still ahead and {@link AsOfEventResolver} for a
 * passed one. Any place typed WOODLAND or BLUEBELL, and a pure
 * wildlife hide, has no history.
 */
@Service
public class ForecastHistoryService {

    private final LocationService locationService;
    private final SolarEventFreshness solarEventFreshness;
    private final EvaluationViewService evaluationViewService;
    private final AsOfEventResolver asOfEventResolver;
    private final ForecastEvaluationRepository forecastEvaluationRepository;
    private final ForecastRunDispositionRepository dispositionRepository;
    private final Clock clock;

    /**
     * Creates the service.
     *
     * @param locationService              the enabled places
     * @param solarEventFreshness          each place's own sunrise or sunset
     * @param evaluationViewService        what the card shows for a slot still ahead
     * @param asOfEventResolver            what the card showed for a passed slot
     * @param forecastEvaluationRepository the scored rows
     * @param dispositionRepository        the stability skips
     * @param clock                        supplies "now"
     */
    public ForecastHistoryService(LocationService locationService,
            SolarEventFreshness solarEventFreshness, EvaluationViewService evaluationViewService,
            AsOfEventResolver asOfEventResolver,
            ForecastEvaluationRepository forecastEvaluationRepository,
            ForecastRunDispositionRepository dispositionRepository, Clock clock) {
        this.locationService = locationService;
        this.solarEventFreshness = solarEventFreshness;
        this.evaluationViewService = evaluationViewService;
        this.asOfEventResolver = asOfEventResolver;
        this.forecastEvaluationRepository = forecastEvaluationRepository;
        this.dispositionRepository = dispositionRepository;
        this.clock = clock;
    }

    /**
     * How one slot's forecast has moved.
     *
     * @param locationId the place
     * @param date       the event date
     * @param type       SUNRISE or SUNSET
     * @return the history, empty where there is none
     * @throws NoSuchElementException if no enabled place has the id
     */
    public ForecastHistory history(long locationId, LocalDate date, TargetType type) {
        LocationEntity location = locationService.findAllEnabled().stream()
                .filter(l -> l.getId() == locationId)
                .findFirst()
                .orElseThrow(() -> new NoSuchElementException("Location not found"));
        return read(location, date, type).history();
    }

    /**
     * What the card shows for a slot, and how it moved. The state and stars are the ones the history's
     * last point is made to agree with, so they stand even where there is no honest history to give.
     *
     * @param state         what kind of answer the card shows
     * @param stars         the star, null unless rated
     * @param history       how it moved, empty where there is nothing honest to show
     * @param tooChangeable true when it is not rated, the latest skip was for changeable weather and nothing has
     *                      been sent to Claude since; the history carries the same answer, since it drops the
     *                      skips of a slot that was only ever skipped
     */
    public record Reading(State state, Integer stars, ForecastHistory history, boolean tooChangeable) {

        /** Nothing is shown and nothing has moved. */
        static final Reading NOTHING = new Reading(State.NOT_RATED, null, ForecastHistory.EMPTY,
                false);
    }

    /**
     * One slot's current state together with its history.
     *
     * @param location an enabled place, already loaded
     * @param date     the event date
     * @param type     SUNRISE or SUNSET
     * @return the reading
     */
    public Reading read(LocationEntity location, LocalDate date, TargetType type) {
        if (AsOfEventResolver.isCanopyBearing(location) || location.isWildlifeOnly()) {
            return Reading.NOTHING;
        }
        LocalDateTime eventTime = solarEventFreshness.eventTime(location, date, type);
        if (eventTime == null) {
            return Reading.NOTHING;
        }
        Instant event = eventTime.toInstant(ZoneOffset.UTC);
        List<ForecastEvaluationEntity> rows = forecastEvaluationRepository
                .findScoredByEventInstant(List.of(location.getId()), date, type, event);
        LocalDateTime now = LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        Served served = PlanWindowProjector.hasPassed(eventTime, now)
                ? servedAtEvent(asOfEventResolver.resolve(location, date, type, event))
                : servedNow(evaluationViewService.forLocation(location.getId(), date, type), rows);
        List<StabilitySkip> skips = dispositionRepository
                .findStabilitySkipsOfSlot(location.getName(), date, type.name(), event);
        boolean tooChangeable = served.state() == State.NOT_RATED && tooChangeable(location, date, type, event, skips);
        return new Reading(served.state(), served.stars(),
                ForecastHistoryBuilder.build(rows, skips, event, served).withTooChangeable(tooChangeable),
                tooChangeable);
    }

    /**
     * Whether changeable weather is why there is no rating: the newest skip says so and nothing has been sent or
     * has failed since, or a result on its way (or a failure) would be blamed on the weather. Only for an event
     * still at least two days off: nearer than that the settledness rule no longer skips it.
     */
    private boolean tooChangeable(LocationEntity location, LocalDate date, TargetType type, Instant event,
            List<StabilitySkip> skips) {
        if (ForecastHorizon.daysAhead(date, clock) < 2) {
            return false;
        }
        return ForecastHistoryBuilder.latestChangeableSkip(skips, event)
                .map(at -> !forecastEvaluationRepository.existsSubmittedSince(location.getId(), date, type,
                        LocalDateTime.ofInstant(at, ZoneOffset.UTC))
                        && !dispositionRepository.existsSkippedErrorSince(location.getName(), date, type.name(), at))
                .orElse(false);
    }

    /** A passed slot: the served result, else the as-of-event row. */
    private static Served servedAtEvent(AsOfEvent asOf) {
        BriefingEvaluationResult result = asOf.result();
        if (result != null) {
            return served(result.rating(), result.triageReason(), result.evaluatedAt(), null);
        }
        ForecastEvaluationEntity row = asOf.forecastRow();
        if (row == null) {
            return Served.NOTHING;
        }
        TriageReason reason = row.getTriage() == null ? null : row.getTriage().getReason();
        return served(asOf.forecastRating(), reason, row.getScoredAt(), row);
    }

    /**
     * A slot still ahead: the merged view. A view served from the cache is as old as the cache
     * write; one served from a row became visible when that row was scored.
     */
    private static Served servedNow(LocationEvaluationView view, List<ForecastEvaluationEntity> rows) {
        if (view.source() == LocationEvaluationView.Source.NONE) {
            return Served.NOTHING;
        }
        if (view.source() == LocationEvaluationView.Source.CACHED_EVALUATION) {
            return served(view.rating(), view.triageReason(), view.evaluatedAt(), null);
        }
        ForecastEvaluationEntity row = rows.stream()
                .filter(r -> Objects.equals(EvaluationViewService.forecastRunInstant(r), view.evaluatedAt())
                        && Objects.equals(r.getRating(), view.rating()))
                .findFirst()
                .orElse(null);
        return served(view.rating(), view.triageReason(), row == null ? null : row.getScoredAt(), row);
    }

    private static Served served(Integer stars, TriageReason triageReason, Instant at,
            ForecastEvaluationEntity row) {
        if (stars != null) {
            return new Served(State.RATED, stars, at, row);
        }
        if (triageReason != null) {
            return new Served(State.STOOD_DOWN, null, at, row);
        }
        return Served.NOTHING;
    }
}
