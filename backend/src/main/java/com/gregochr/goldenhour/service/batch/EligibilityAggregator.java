package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.ForecastStability;

import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Per-cycle counters that cross-tab included and excluded candidate counts
 * by {@code (daysAhead, stability)}. Used to emit the single-line
 * {@code [BATCH ELIG]} INFO summary that operators rely on to confirm Gate 4
 * is honouring its policy table after each scheduled run.
 */
final class EligibilityAggregator {

    private final Map<Integer, EnumMap<ForecastStability, Integer>> included =
            new LinkedHashMap<>();
    private final Map<Integer, EnumMap<ForecastStability, Integer>> excluded =
            new LinkedHashMap<>();

    void recordIncluded(int daysAhead, ForecastStability stability) {
        bump(included, daysAhead, stability);
    }

    void recordExcluded(int daysAhead, ForecastStability stability) {
        bump(excluded, daysAhead, stability);
    }

    private static void bump(
            Map<Integer, EnumMap<ForecastStability, Integer>> sink,
            int daysAhead, ForecastStability stability) {
        sink.computeIfAbsent(daysAhead, k -> new EnumMap<>(ForecastStability.class))
                .merge(stability, 1, Integer::sum);
    }

    /**
     * Formats a single readable line of the form:
     * {@code included T+0=5(S:3,T:1,U:1) T+2=18(S:12,T:6) | excluded T+2=1(U:1) T+3=4(T:3,U:1)}.
     */
    String formatSummary() {
        return "included " + formatBlock(included) + " | excluded " + formatBlock(excluded);
    }

    private static String formatBlock(
            Map<Integer, EnumMap<ForecastStability, Integer>> block) {
        if (block.isEmpty()) {
            return "none";
        }
        StringBuilder sb = new StringBuilder();
        block.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .forEach(entry -> {
                    if (sb.length() > 0) {
                        sb.append(' ');
                    }
                    int total = entry.getValue().values().stream()
                            .mapToInt(Integer::intValue).sum();
                    sb.append("T+").append(entry.getKey()).append('=').append(total);
                    sb.append('(');
                    boolean first = true;
                    for (Map.Entry<ForecastStability, Integer> e : entry.getValue().entrySet()) {
                        if (!first) {
                            sb.append(',');
                        }
                        sb.append(initial(e.getKey())).append(':').append(e.getValue());
                        first = false;
                    }
                    sb.append(')');
                });
        return sb.toString();
    }

    private static char initial(ForecastStability stability) {
        return switch (stability) {
            case SETTLED      -> 'S';
            case TRANSITIONAL -> 'T';
            case UNSETTLED    -> 'U';
        };
    }
}
