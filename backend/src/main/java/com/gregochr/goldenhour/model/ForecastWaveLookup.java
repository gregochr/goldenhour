package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.MarineWaveEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.MarineWaveRepository;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Resolves the coastal sea-state (significant wave height and WMO band) that {@link ForecastDtoMapper}
 * serves on each forecast row, from the shared {@code marine_wave} carrier.
 *
 * <p>Package-private collaborator of {@link ForecastDtoMapper}, constructed by it; not a Spring bean.
 * Both the per-row and the bulk lookup apply the same coastal gate ({@link #isCoastalWaveSlot}), so a
 * location reclassified inland whose stale {@code marine_wave} rows still exist resolves to
 * {@link WaveInfo#NONE} on both.
 */
final class ForecastWaveLookup {

    private final MarineWaveRepository marineWaveRepository;

    /**
     * The coastal sea-state (significant wave height + WMO band) for a forecast row, or empty.
     *
     * @param waveHeightMetres significant wave height Hs in metres, or null
     * @param seaState         the WMO band label, or null
     */
    record WaveInfo(Double waveHeightMetres, String seaState) {
        static final WaveInfo NONE = new WaveInfo(null, null);
    }

    /**
     * The earliest and latest target dates of a batch of entities.
     *
     * @param min the earliest target date
     * @param max the latest target date
     */
    record DateRange(LocalDate min, LocalDate max) {

        /**
         * The range spanned by the non-null target dates of the entities.
         *
         * @param entities the entities about to be mapped
         * @return the range, or empty when no entity carries a target date
         */
        static Optional<DateRange> of(List<ForecastEvaluationEntity> entities) {
            LocalDate min = null;
            LocalDate max = null;
            for (ForecastEvaluationEntity e : entities) {
                LocalDate d = e.getTargetDate();
                if (d == null) {
                    continue;
                }
                if (min == null || d.isBefore(min)) {
                    min = d;
                }
                if (max == null || d.isAfter(max)) {
                    max = d;
                }
            }
            return min == null ? Optional.empty() : Optional.of(new DateRange(min, max));
        }
    }

    /**
     * Constructs the lookup.
     *
     * @param marineWaveRepository source of coastal sea-state (Hs)
     */
    ForecastWaveLookup(MarineWaveRepository marineWaveRepository) {
        this.marineWaveRepository = marineWaveRepository;
    }

    /**
     * True when a location/date/event could carry a coastal sea-state: a non-HOURLY solar event at a
     * location with a tide preference.
     *
     * @param location the forecast location
     * @param date     the target date
     * @param type     the target event type
     * @return true if the slot is a coastal solar slot
     */
    boolean isCoastalWaveSlot(LocationEntity location, LocalDate date, TargetType type) {
        return location != null && location.getId() != null && date != null
                && type != null && type != TargetType.HOURLY
                && location.getTideType() != null && !location.getTideType().isEmpty();
    }

    /**
     * Resolves the coastal sea-state for a location/date/event from the {@code marine_wave} carrier.
     * Returns {@link WaveInfo#NONE} for inland locations (no tide preference), non-solar events, or
     * when no wave sample was persisted for that key.
     *
     * @param location the forecast location (coastal check via tide preference)
     * @param date     the target date
     * @param type     the target event type
     * @return the sea-state info, or {@link WaveInfo#NONE}
     */
    WaveInfo resolveWave(LocationEntity location, LocalDate date, TargetType type) {
        if (!isCoastalWaveSlot(location, date, type)) {
            return WaveInfo.NONE;
        }
        return marineWaveRepository
                .findByLocation_IdAndEvaluationDateAndEventType(location.getId(), date, type)
                .map(MarineWaveEntity::getSignificantWaveHeightMetres)
                .filter(hs -> hs != null)
                .map(hs -> new WaveInfo(hs, SeaState.fromHs(hs).label()))
                .orElse(WaveInfo.NONE);
    }

    /**
     * The sea-state for one row: from the preloaded map for a coastal slot when one was loaded (an
     * absent key means no wave was persisted), otherwise through {@link #resolveWave}, which
     * short-circuits to NONE without a query for a non-coastal slot, so a stale {@code marine_wave}
     * row on a reclassified-inland location is never surfaced.
     *
     * @param location  the forecast location
     * @param date      the target date
     * @param type      the target event type
     * @param waveByKey the preloaded map from {@link #preloadWaves}, or null on the single-row path
     * @return the sea-state info, or {@link WaveInfo#NONE}
     */
    WaveInfo forRow(LocationEntity location, LocalDate date, TargetType type,
            Map<String, WaveInfo> waveByKey) {
        if (waveByKey != null && isCoastalWaveSlot(location, date, type)) {
            return waveByKey.getOrDefault(location.getId() + "|" + date + "|" + type, WaveInfo.NONE);
        }
        return resolveWave(location, date, type);
    }

    /**
     * Loads the coastal sea-state for every row's date range in one query and indexes it by
     * {@code locationId|date|eventType}, so the bulk path resolves waves with a map lookup instead of
     * a per-row {@code marine_wave} query.
     *
     * @param entities the entities about to be mapped
     * @return a map from {@code locationId|date|eventType} to its {@link WaveInfo}
     */
    Map<String, WaveInfo> preloadWaves(List<ForecastEvaluationEntity> entities) {
        Optional<DateRange> range = DateRange.of(entities);
        if (range.isEmpty()) {
            return Map.of();
        }
        Map<String, WaveInfo> byKey = new HashMap<>();
        for (MarineWaveEntity w : marineWaveRepository.findByEvaluationDateBetween(
                range.get().min(), range.get().max())) {
            Double hs = w.getSignificantWaveHeightMetres();
            if (hs == null || w.getLocation() == null || w.getLocation().getId() == null) {
                continue;
            }
            String key = w.getLocation().getId() + "|" + w.getEvaluationDate() + "|" + w.getEventType();
            byKey.put(key, new WaveInfo(hs, SeaState.fromHs(hs).label()));
        }
        return byKey;
    }
}
