package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.Verdict;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The briefing's pure text builders: tide highlights, the combined tide label and the region
 * summary line. {@link BriefingVerdictEvaluator} delegates to these; this class is plain Java, not
 * a bean.
 */
final class BriefingVerdictText {

    private BriefingVerdictText() {
    }

    /**
     * Extracts tide highlights from slots, grouped by classification with counts.
     *
     * @param slots the location slots
     * @return list of count-based tide summaries (e.g. "King Tide at 3 coastal spots")
     */
    static List<String> buildTideHighlights(List<BriefingSlot> slots) {
        Map<String, Integer> countsByLabel = new LinkedHashMap<>();
        for (BriefingSlot slot : slots) {
            BriefingVerdictEvaluator.TideContext ctx = new BriefingVerdictEvaluator.TideContext(
                    slot.tide().tideState(), Boolean.TRUE.equals(slot.tide().tideAligned()),
                    slot.tide().heightAboveP95(), slot.tide().heightAboveSpringThreshold(),
                    slot.tide().lunarTideType(), false);
            String label = combinedTideLabel(ctx);
            if (label != null) {
                countsByLabel.merge(label, 1, Integer::sum);
            }
        }
        if (countsByLabel.isEmpty()) {
            return List.of();
        }
        List<String> highlights = new ArrayList<>();
        for (Map.Entry<String, Integer> entry : countsByLabel.entrySet()) {
            int count = entry.getValue();
            highlights.add(entry.getKey() + " at " + count + " coastal spot"
                    + (count != 1 ? "s" : ""));
        }
        return highlights;
    }

    /**
     * Generates a combined tide label from lunar and statistical dimensions.
     *
     * @param tide the tide context
     * @return combined label, or null if nothing notable
     */
    static String combinedTideLabel(BriefingVerdictEvaluator.TideContext tide) {
        // Lunar dimension
        String lunarLabel = null;
        if (tide.lunarTideType() == LunarTideType.KING_TIDE) {
            lunarLabel = "King Tide";
        } else if (tide.lunarTideType() == LunarTideType.SPRING_TIDE) {
            lunarLabel = "Spring Tide";
        }

        // Statistical dimension (renamed from "King"/"Spring" to avoid confusion)
        String statLabel = null;
        if (tide.heightAboveP95()) {
            statLabel = "Extra Extra High";
        } else if (tide.heightAboveSpringThreshold()) {
            statLabel = "Extra High";
        }

        if (lunarLabel != null && statLabel != null) {
            return lunarLabel + ", " + statLabel;
        }
        if (lunarLabel != null) {
            return lunarLabel;
        }
        return statLabel;
    }

    /**
     * Builds a one-line summary for a region.
     *
     * @param verdict        the region verdict
     * @param slots          the child slots
     * @param tideHighlights tide highlight strings
     * @return human-readable summary
     */
    static String buildRegionSummary(Verdict verdict, List<BriefingSlot> slots,
            List<String> tideHighlights) {
        String conditionText = conditionText(verdict, slots);
        if (!tideHighlights.isEmpty()) {
            return conditionText + ", " + String.join(", ", tideHighlights).toLowerCase();
        }
        return conditionText;
    }

    /**
     * The condition clause of a region summary, worded by the region verdict.
     *
     * @param verdict the region verdict
     * @param slots   the child slots
     * @return the condition text, without tide highlights
     */
    static String conditionText(Verdict verdict, List<BriefingSlot> slots) {
        long goCount = slots.stream().filter(s -> s.verdict() == Verdict.GO).count();
        int total = slots.size();

        if (verdict == Verdict.GO) {
            return "Go at " + goCount + " of " + total + " location" + (total != 1 ? "s" : "");
        }
        if (verdict == Verdict.STANDDOWN) {
            long standdownCount = slots.stream()
                    .filter(s -> s.verdict() == Verdict.STANDDOWN).count();
            if (standdownCount == total) {
                return "Heavy cloud and rain across all " + total + " location"
                        + (total != 1 ? "s" : "");
            }
            return "Poor conditions at " + standdownCount + " of " + total
                    + " location" + (total != 1 ? "s" : "");
        }
        return "Mixed conditions across " + total + " location" + (total != 1 ? "s" : "");
    }
}
