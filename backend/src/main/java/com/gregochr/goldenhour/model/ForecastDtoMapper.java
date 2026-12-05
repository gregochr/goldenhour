package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.TriageDetails;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastBluebellLookup.BluebellInfo;
import com.gregochr.goldenhour.model.ForecastEvaluationDtoAssembler.LightWindows;
import com.gregochr.goldenhour.model.ForecastWaveLookup.DateRange;
import com.gregochr.goldenhour.model.ForecastWaveLookup.WaveInfo;
import com.gregochr.goldenhour.repository.ForecastScoreRepository;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.LunarPhaseService;
import com.gregochr.goldenhour.service.SolarService;
import static com.gregochr.goldenhour.model.ForecastEvaluationDtoAssembler.proOnly;

import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Maps {@link ForecastEvaluationEntity} to {@link ForecastEvaluationDto} with role-based
 * shaping.
 *
 * <p>The Red Sky and Golden Hour scores and the per-location written why ({@code summary} and the
 * detail {@code headline}) are Pro features (docs/engineering/pro-features-gate-plan.md §6): LITE
 * users get them null, on rich rows, sparse cached-only rows and detail alike, while the star
 * rating is free. PRO and ADMIN users receive the enhanced (directional cloud) values. The
 * {@code basic_*} columns are an internal persistence detail and are never served.
 */
@Component
public class ForecastDtoMapper {

    private final LunarPhaseService lunarPhaseService;
    private final SolarService solarService;
    private final ForecastBluebellLookup bluebells;
    private final ForecastWaveLookup waves;
    private final EvaluationViewService evaluationViewService;

    /**
     * Constructs a {@code ForecastDtoMapper}.
     *
     * @param lunarPhaseService       service for lunar phase and tide classification
     * @param solarService            service for solar window calculations
     * @param bluebellSeason          the configured bluebell season window
     * @param forecastScoreRepository source of the Claude BLUEBELL rating (1–5) for the DTO
     * @param marineWaveRepository    source of coastal sea-state (Hs) for the DTO
     * @param evaluationViewService   source of the stability-skip lookup that retracts a BLUEBELL
     *                                rating a nightly Gate 4 skip has superseded (see
     *                                {@code SlotSignalReader}'s javadoc for the same rule
     *                                applied to the hot-topic read path)
     */
    public ForecastDtoMapper(LunarPhaseService lunarPhaseService, SolarService solarService,
            SeasonalWindow bluebellSeason, ForecastScoreRepository forecastScoreRepository,
            MarineWaveRepository marineWaveRepository, EvaluationViewService evaluationViewService) {
        this.lunarPhaseService = lunarPhaseService;
        this.solarService = solarService;
        this.bluebells = new ForecastBluebellLookup(bluebellSeason, forecastScoreRepository);
        this.waves = new ForecastWaveLookup(marineWaveRepository);
        this.evaluationViewService = evaluationViewService;
    }

    /**
     * Maps a list of entities to DTOs for the given role.
     *
     * @param entities the forecast evaluation entities
     * @param isLiteUser true if the caller is a LITE_USER
     * @return the mapped DTOs in the same order
     */
    public List<ForecastEvaluationDto> toDtoList(List<ForecastEvaluationEntity> entities,
            boolean isLiteUser) {
        // Preload the whole window's coastal sea-state in one query (avoids a marine_wave SELECT
        // per coastal row), and memoise the per-date lunar classification (identical for every row
        // on a given date) instead of recomputing it for all rows. The stability-skip map is the
        // same shape of preload, one query for the whole list rather than one per BLUEBELL row.
        Map<String, WaveInfo> waveByKey = waves.preloadWaves(entities);
        Map<String, Instant> stabilitySkips = preloadStabilitySkips(entities);
        Map<LocalDate, LunarInfo> lunarByDate = new HashMap<>();
        return entities.stream()
                .map(e -> toDto(e, isLiteUser, waveByKey, lunarByDate, stabilitySkips))
                .toList();
    }

    /**
     * Maps a list of entities to slim {@link ForecastListDto} projections for the map/list load path.
     * The heavy popup-only fields are omitted (fetched lazily per location via the detail endpoint);
     * this carries only the marker/grouping/comfort fields plus the scores, which LITE users get null.
     *
     * @param entities the forecast evaluation entities
     * @param isLiteUser true if the caller is a LITE_USER
     * @return the slim DTOs in the same order
     */
    public List<ForecastListDto> toListDtoList(List<ForecastEvaluationEntity> entities,
            boolean isLiteUser) {
        return entities.stream()
                .map(e -> toListDto(e, isLiteUser))
                .toList();
    }

    /**
     * Maps a single entity to a slim {@link ForecastListDto}. The potentials are role-shaped
     * identically to {@link #toDto(ForecastEvaluationEntity, boolean)}: LITE users get null, others
     * get the enhanced (directional) scores. {@code summary}/{@code triageMessage}
     * are left {@code null} — a rich row has a persisted id, so the popup fetches them via the detail
     * endpoint rather than shipping the big text on every list row.
     *
     * @param entity the forecast evaluation entity
     * @param isLiteUser true if the caller is a LITE_USER
     * @return the slim DTO
     */
    private ForecastListDto toListDto(ForecastEvaluationEntity entity, boolean isLiteUser) {
        Integer fierySky = isLiteUser ? null : entity.getFierySkyPotential();
        Integer goldenHour = isLiteUser ? null : entity.getGoldenHourPotential();
        TriageDetails triage = TriageDetails.orEmpty(entity.getTriage());
        return new ForecastListDto(
                entity.getId(),
                entity.getLocationName(),
                entity.getLocationLat(),
                entity.getLocationLon(),
                entity.getTargetDate(),
                entity.getTargetType(),
                entity.getForecastRunAt(),
                entity.getSolarEventTime(),
                entity.getAzimuthDeg(),
                entity.getRating(),
                fierySky,
                goldenHour,
                isLiteUser ? TriageReason.forLite(triage.getReason()) : triage.getReason(),
                null,
                null,
                entity.getTemperatureCelsius(),
                entity.getApparentTemperatureCelsius(),
                entity.getWindSpeed(),
                entity.getWindDirection(),
                entity.getPrecipitation(),
                entity.getPrecipitationProbabilityPercent());
    }

    /**
     * Builds a slim {@link ForecastListDto} from a sparse cached-only view (no persisted id). Because
     * there is no by-id detail fetch path for a sparse row, its {@code summary} and
     * {@code triageMessage} are carried inline so the popup can still show the "why" text. Comfort
     * fields are {@code null} (a cached-only row has no atmospherics). For a LITE reader the
     * potentials and the {@code summary} are null, as on a rich row; the rating and the stand-down
     * message are free.
     *
     * @param view the cached-only evaluation view
     * @param location the resolved location
     * @param isLiteUser true if the caller is not PRO or ADMIN (the potentials and summary go)
     * @return the slim DTO with a null id
     */
    public ForecastListDto toSparseListDto(LocationEvaluationView view, LocationEntity location,
            boolean isLiteUser) {
        LocalDate date = view.date();
        TargetType type = view.targetType();
        boolean tideReasonHidden = isLiteUser && view.triageReason() == TriageReason.TIDE_MISALIGNED;
        double lat = location.getLat();
        double lon = location.getLon();
        SolarEvent solar = solarEventFor(lat, lon, date, type);
        LocalDateTime forecastRunAt = view.evaluatedAt() != null
                ? LocalDateTime.ofInstant(view.evaluatedAt(), ZoneOffset.UTC)
                : null;

        return new ForecastListDto(
                null, location.getName(), BigDecimal.valueOf(lat), BigDecimal.valueOf(lon),
                date, type, forecastRunAt, solar.time(), solar.azimuthDeg(), view.rating(),
                proOnly(isLiteUser, view.fierySkyPotential()), proOnly(isLiteUser, view.goldenHourPotential()),
                isLiteUser ? TriageReason.forLite(view.triageReason()) : view.triageReason(),
                proOnly(isLiteUser, view.summary()), tideReasonHidden ? null : view.triageMessage(),
                null, null, null, null, null, null);
    }

    /**
     * The sunrise or sunset time and azimuth for a sparse row. Left null for HOURLY rows, rows without
     * a date or type, and when the calculation fails (e.g. a polar edge case); a failure after the time
     * was computed keeps the time and leaves only the azimuth null.
     */
    private SolarEvent solarEventFor(double lat, double lon, LocalDate date, TargetType type) {
        LocalDateTime solarEventTime = null;
        Integer azimuthDeg = null;
        if (date != null && type != null && type != TargetType.HOURLY) {
            try {
                boolean isSunrise = type == TargetType.SUNRISE;
                solarEventTime = isSunrise
                        ? solarService.sunriseUtc(lat, lon, date)
                        : solarService.sunsetUtc(lat, lon, date);
                azimuthDeg = isSunrise
                        ? solarService.sunriseAzimuthDeg(lat, lon, date)
                        : solarService.sunsetAzimuthDeg(lat, lon, date);
            } catch (Exception ignored) {
                // Graceful — leave null if calculation fails (e.g. polar edge case)
            }
        }
        return new SolarEvent(solarEventTime, azimuthDeg);
    }

    /**
     * Per-date lunar classification, memoised across the rows of a single mapping pass.
     *
     * @param tideType the astronomical tide classification for the date
     * @param phase    the human-readable moon phase for the date
     */
    private record LunarInfo(LunarTideType tideType, String phase) {
        static final LunarInfo NONE = new LunarInfo(null, null);
    }

    /**
     * The sunrise or sunset instant and azimuth of a sparse row; either may be null when the
     * calculation fails part-way.
     *
     * @param time       the solar event time (UTC), or null
     * @param azimuthDeg the solar event azimuth, or null
     */
    private record SolarEvent(LocalDateTime time, Integer azimuthDeg) {
    }

    /**
     * Loads the whole window's stability-skip instants in one query, mirroring
     * {@code ForecastWaveLookup.preloadWaves}'s shape — so {@link #toDto} can retract a stale BLUEBELL component with
     * a map lookup instead of a per-row query, exactly as {@code SlotSignalReader} does for the
     * hot-topic read path (see that class's javadoc for why a component score is evidence like a
     * rating, and is retracted by the same nightly Gate 4 skip the same way).
     *
     * @param entities the entities about to be mapped
     * @return {@code "locationName|date|targetType"} to that slot's most recent stability-skip instant
     */
    private Map<String, Instant> preloadStabilitySkips(List<ForecastEvaluationEntity> entities) {
        Optional<DateRange> range = DateRange.of(entities);
        if (range.isEmpty()) {
            return Map.of();
        }
        return evaluationViewService.loadStabilitySkips(range.get().min(), range.get().max());
    }

    /**
     * Maps a single entity to a DTO, shaping the Pro-only fields by user tier.
     *
     * <p>For LITE users, {@code fierySkyPotential}, {@code goldenHourPotential}, {@code summary}
     * and {@code headline} are null, as are the tide heights ({@code nextHighTideHeightMetres},
     * {@code nextLowTideHeightMetres}) and the tide match ({@code tideAligned}); the star rating, tide
     * state, high/low-water times and surge block are free. For PRO/ADMIN users, the enhanced
     * directional scores, summary, headline and tide heights are used directly.
     *
     * @param entity     the forecast evaluation entity
     * @param isLiteUser true if the caller is a LITE_USER
     * @return the mapped DTO
     */
    public ForecastEvaluationDto toDto(ForecastEvaluationEntity entity, boolean isLiteUser) {
        // Single-row path: no preloaded wave map (falls back to a per-row query) and a fresh
        // one-entry lunar memo. The bulk path (toDtoList) shares preloaded/memoised maps. The
        // stability-skip load is a single-date query here — this endpoint already pays several
        // per-row queries (wave, bluebell) for the one row it serves.
        Map<String, Instant> stabilitySkips = entity.getTargetDate() != null
                ? evaluationViewService.loadStabilitySkips(entity.getTargetDate(), entity.getTargetDate())
                : Map.of();
        return toDto(entity, isLiteUser, null, new HashMap<>(), stabilitySkips);
    }

    private ForecastEvaluationDto toDto(ForecastEvaluationEntity entity, boolean isLiteUser,
            Map<String, WaveInfo> waveByKey, Map<LocalDate, LunarInfo> lunarByDate,
            Map<String, Instant> stabilitySkips) {
        LunarInfo lunar = lunarFor(entity.getTargetDate(), lunarByDate);
        LightWindows light = lightWindows(entity);
        BluebellInfo bluebell = bluebells.resolve(entity, stabilitySkips);
        WaveInfo wave = waves.forRow(entity.getLocation(), entity.getTargetDate(), entity.getTargetType(),
                waveByKey);
        return ForecastEvaluationDtoAssembler.assemble(entity, isLiteUser, lunar.tideType(), lunar.phase(),
                light, bluebell, wave);
    }

    /**
     * Lunar classification — deterministic from the target date, so memoised per date across rows.
     *
     * @param date        the target date, or null
     * @param lunarByDate the per-pass memo
     * @return the classification, or {@link LunarInfo#NONE} when the date is null
     */
    private LunarInfo lunarFor(LocalDate date, Map<LocalDate, LunarInfo> lunarByDate) {
        if (date == null) {
            return LunarInfo.NONE;
        }
        return lunarByDate.computeIfAbsent(date,
                d -> new LunarInfo(lunarPhaseService.classifyTide(d), lunarPhaseService.getMoonPhase(d)));
    }

    /**
     * The golden/blue hour window of a solar row — elevation-based, not plus or minus 60 minutes.
     * Null for HOURLY rows, rows without a date, type or coordinates, and when the calculation fails
     * (e.g. a polar edge case).
     *
     * @param entity the forecast evaluation entity
     * @return the window, or {@link LightWindows#NONE}
     */
    private LightWindows lightWindows(ForecastEvaluationEntity entity) {
        if (entity.getTargetDate() == null || entity.getTargetType() == null
                || entity.getTargetType() == TargetType.HOURLY
                || entity.getLocationLat() == null || entity.getLocationLon() == null) {
            return LightWindows.NONE;
        }
        try {
            boolean isSunrise = entity.getTargetType() == TargetType.SUNRISE;
            SolarService.SolarWindow sw = solarService.goldenBlueWindow(
                    entity.getLocationLat().doubleValue(),
                    entity.getLocationLon().doubleValue(),
                    entity.getTargetDate(), isSunrise);
            return new LightWindows(sw.goldenHourStart(), sw.goldenHourEnd(), sw.blueHourStart(), sw.blueHourEnd());
        } catch (Exception ignored) {
            // Graceful — leave null if calculation fails (e.g. polar edge case)
            return LightWindows.NONE;
        }
    }
}
