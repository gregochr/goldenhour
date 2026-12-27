package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.InversionProfile;

import java.util.Comparator;
import java.util.List;

/**
 * The wind across the top of an elevated layer for {@link InversionScoreCalculatorV2} (Phase 3): its speed and
 * the pressure level it was read at. The rules are described on {@link InversionScoreCalculatorV2}.
 *
 * @param metresPerSecond the wind speed in m/s
 * @param levelHpa        the pressure level the wind was read at
 */
record InversionSummitWind(double metresPerSecond, int levelHpa) {

    /**
     * The wind across the top of an elevated layer at the event slot: the larger of the wind at the level
     * nearest the layer's base height and at the next valid level above it.
     *
     * @param slot       the event slot's valley hour, whose levels are read
     * @param baseHeight the chosen layer's base height in metres (the layer may come from another hour)
     * @param h0         the valley floor, for the walk's
     *                   {@value InversionScoreCalculatorV2#MIN_LEVEL_ABOVE_FLOOR_M} m level filter
     * @return the wind and its level, or null when neither level has a wind reading
     */
    static InversionSummitWind at(InversionProfile.Hour slot, double baseHeight, int h0) {
        List<InversionProfile.Level> valid = slot.levels().stream()
                .filter(l -> l.heightMetres() != null
                        && l.heightMetres() >= h0 + InversionScoreCalculatorV2.MIN_LEVEL_ABOVE_FLOOR_M)
                .sorted(Comparator.comparingDouble(InversionProfile.Level::heightMetres))
                .toList();
        if (valid.isEmpty()) {
            return null;
        }
        int baseIndex = 0;
        for (int i = 1; i < valid.size(); i++) {
            // Ascending, so <= lets a tie go to the higher level.
            if (Math.abs(valid.get(i).heightMetres() - baseHeight)
                    <= Math.abs(valid.get(baseIndex).heightMetres() - baseHeight)) {
                baseIndex = i;
            }
        }
        InversionSummitWind found = null;
        for (int i = baseIndex; i <= Math.min(baseIndex + 1, valid.size() - 1); i++) {
            InversionProfile.Level level = valid.get(i);
            // Strictly larger only, so a tie keeps the lower level.
            if (level.windSpeedMs() != null && (found == null || level.windSpeedMs() > found.metresPerSecond())) {
                found = new InversionSummitWind(level.windSpeedMs(), level.pressureHpa());
            }
        }
        return found;
    }
}
