package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.NightAurora;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.service.aurora.AuroraNightWindows;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** One night's aurora answer, from stored rows and the live alert. */
@Component
class NightAuroraReader {

    private final AuroraForecastResultRepository auroraRepository;
    private final AuroraStateCache auroraStateCache;
    private final AuroraProperties auroraProperties;
    private final AuroraNightWindows nightWindows;

    NightAuroraReader(AuroraForecastResultRepository auroraRepository, AuroraStateCache auroraStateCache,
            AuroraProperties auroraProperties, AuroraNightWindows nightWindows) {
        this.auroraRepository = auroraRepository;
        this.auroraStateCache = auroraStateCache;
        this.auroraProperties = auroraProperties;
        this.nightWindows = nightWindows;
    }

    /**
     * Stored ratings first; the live alert's score only for a place with nothing stored, and only for the current
     * night. The verdict's roster is the places a run at this level would score (the Bortle threshold), plus any
     * that carry a rating.
     */
    NightAurora aurora(LocalDate date, boolean currentNight, List<LocationEntity> roster, NightAnswerer answerer) {
        Set<Long> ids = roster.stream().map(LocationEntity::getId).collect(Collectors.toSet());
        Map<Long, NightRating> ratings = new HashMap<>();
        boolean strong = addStored(date, ids, ratings);
        if (currentNight) {
            strong |= addLive(ids, ratings);
        }
        if (ratings.isEmpty()) {
            return new NightAurora(false, false, null, null, Map.of(), List.of());
        }
        int threshold = strong ? auroraProperties.getBortleThreshold().getStrong()
                : auroraProperties.getBortleThreshold().getModerate();
        List<LocationEntity> scorable = roster.stream()
                .filter(p -> p.getBortleClass() <= threshold || ratings.containsKey(p.getId()))
                .toList();
        NightAnswerer.Answer answer = answerer.answer(date, scorable, ratings);
        NightRating bestRating = answer.best() == null ? null : ratings.get(answer.best().locationId());
        // Nautical dawn on the morning of `date` ended the night before: it is when the night named `date`
        // became the current one.
        boolean cloudAssumed = bestRating != null && bestRating.runTimestamp() != null
                && bestRating.runTimestamp()
                        .isBefore(nightWindows.nauticalDawn(date).toInstant(ZoneOffset.UTC));
        return new NightAurora(true, cloudAssumed, answer.verdict(), answer.best(), answer.byTier(),
                answer.order());
    }

    /** Adds the stored ratings; true when any was made at the strong level. */
    private boolean addStored(LocalDate date, Set<Long> ids, Map<Long, NightRating> ratings) {
        boolean strong = false;
        for (AuroraForecastResultEntity row
                : auroraRepository.findByForecastDateAndSimulatedFalseFetchingLocation(date)) {
            Long id = row.getLocation().getId();
            if (ids.contains(id)) {
                ratings.put(id, new NightRating(row.getStars(), row.isTriaged(), row.getRunTimestamp()));
                strong |= AlertLevel.STRONG.name().equals(row.getAlertLevel());
            }
        }
        return strong;
    }

    /** Adds the live alert's scores where nothing is stored; true when the live alert is strong. */
    private boolean addLive(Set<Long> ids, Map<Long, NightRating> ratings) {
        AuroraStateCache.RealAlertView live = auroraStateCache.realAlertView()
                .filter(view -> view.level().isAlertWorthy())
                .orElse(null);
        if (live == null) {
            return false;
        }
        for (AuroraForecastScore score : live.scores()) {
            Long id = score.location().getId();
            if (ids.contains(id)) {
                ratings.putIfAbsent(id, new NightRating(score.stars(), LiveAuroraScores.isOvercast(score), null));
            }
        }
        return live.level() == AlertLevel.STRONG;
    }
}
