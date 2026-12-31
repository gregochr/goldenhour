package com.gregochr.goldenhour.service;

import static java.util.Map.entry;

import java.util.Map;
import java.util.Set;

/**
 * Every record type reachable from {@code DailyBriefingResponse}, with its components, as reviewed for
 * per-location ratings and prose when sub-region enforcement was built (sub-regions plan S3). The types that
 * carry a rating are handled by {@code LitePickShaper} and proved by {@code LitePickSentinelTest}; the rest were
 * read and found to hold facts, prose about a region or a night, or nothing per-location. A new type or
 * component anywhere in the tree fails the sentinel test's walker until it is reviewed and added here.
 */
final class ReviewedTypes {

    private ReviewedTypes() {
    }

    /**
     * The reviewed table.
     *
     * @return simple type name (nested types as {@code Outer$Inner}) to its component names
     */
    static Map<String, Set<String>> table() {
        return Map.ofEntries(
        entry("DailyBriefingResponse", Set.of(
                "allowedLocationIds", "auroraTomorrow", "auroraTonight", "bigSeas", "days", "generatedAt",
                "headline", "hotTopics", "previousGeneratedAt", "renderedEvents",
                "seasonalFeatures", "stale", "briefingVersion")),
        entry("BriefingDay", Set.of(
                "date", "eventSummaries", "peak")),
        entry("BriefingEventSummary", Set.of(
                "regions", "shapedLeadRegion", "solarEventTime", "targetType", "unregioned", "window")),
        entry("BriefingRegion", Set.of(
                "bestRating", "confidence", "coverageReason", "displayVerdict", "forcedSample", "glossDetail",
                "glossHeadline", "meanRating", "meanRatingDelta", "picksBestRating",
                "regionApparentTemperatureCelsius", "regionName", "regionTemperatureCelsius",
                "regionWeatherCode", "regionWindSpeedMs", "sampleSufficient", "scoredLocationCount", "slots",
                "summary", "tideHighlights", "verdict", "verdictLabel",
                // fog (unscored-reason-card C1): a blanked region's visibility marker; a fact about the weather
                // triage, no rating and no prose, the same for every role.
                // sky (rest-line-plan 3): a blanked stand-down region's common weather sky; weather, no rating and
                // no prose, the same for every role.
                "fog", "sky",
                // changeable (changeable-plan 2): a blanked not-attempted region still inside the rated horizon; a
                // fact about the pipeline's record, no rating and no prose, the same for every role.
                "changeable",
                // worthItCount and placeCount: how many places, no location named and no star; LitePickShaper
                // recomputes them over the reader's own places.
                "worthItCount", "placeCount")),
        entry("BriefingSlot", Set.of(
                "canopy", "claudeHeadline", "claudeRating", "claudeSummary", "displayVerdict", "eclipse",
                "fierySkyPotential", "flags", "gated", "goldenHourPotential", "locationId", "locationName",
                "neighbourOutlier", "skyRating", "solarEventTime", "tide", "verdict",
                "weather", "forced", "triaged", "disposition")),
        // The pipeline's latest disposition of a slot (unscored-reason-card C1): a @JsonIgnore re-run input for the
        // drive tiers, never on the wire, no rating and no prose.
        entry("EvaluationViewService$LatestDisposition", Set.of(
                "category", "cycleEnded", "lowVisibility", "lowCloud")),
        entry("BriefingSlot$WeatherConditions", Set.of(
                "apparentTemperatureCelsius", "highCloudPercent", "humidityPercent", "lowCloudPercent",
                "midCloudPercent", "precipitationMm", "temperatureCelsius", "visibilityMetres", "weatherCode",
                "windSpeedMs",
                // Horizon cloud percentages: plain weather figures, no rating or prose to strip.
                "sunSideLowCloudPercent", "sunSideMidCloudPercent", "sunSideHighCloudPercent",
                "antiSunSideMidCloudPercent", "antiSunSideHighCloudPercent",
                "windDirectionDegrees", "precipitationProbabilityPercent")),
        entry("BriefingSlot$TideInfo", Set.of(
                "heightAboveP95", "heightAboveSpringThreshold", "lunarPhase", "lunarTideType", "moonAtPerigee",
                "nearestExtremeKind", "nearestHighTideHeight", "nearestHighTideTime",
                "nearestSolarOffsetMinutes", "nearestSolarOffsetPhrase", "tideAligned", "tideAlignmentQuality",
                "tideDirection", "tideFitPhrase", "tideHeight", "tideLevel", "tideOnTheLight", "tideShortfall",
                // tideMatch (one-place-card): a Pro timing figure, no rating or prose; BriefingRoleShaper nulls
                // it before LitePickShaper runs.
                "tideState", "tideMatch", "tideGood")),
        entry("BriefingSlot$EclipseSight", Set.of(
                "maximum", "moonAltAtMax", "moonAzAtMax", "moonAzCardinal", "moonrise", "moonset", "race",
                "risesInShadow", "setsInShadow", "stops", "type", "umbraEnd", "umbraStart")),
        entry("BriefingSlot$LightStop", Set.of(
                "key", "time")),
        // warningIds and warningPlaceCounts (weather-warnings W1b) are a serve-time overlay of Met Office warning ids
        // and per-region place counts. A warning is not a rating: no per-location star, no prose, the same for every
        // role, so Lite keeps them (and they ride gated slots untouched).
        entry("BriefingWindow", Set.of(
                "badges", "bestRating", "confidence", "eventTime", "pick", "tide", "tideFacts",
                "verdict", "warningIds", "warningPlaceCounts",
                // coverageReason and fog (unscored-reason-card C1): why a blanked window has no forecast; a fact
                // about the pipeline's record, not a rating or prose, the same for every role.
                "coverageReason", "fog", "sky", "changeable",
                // earlyPromise: the free verdict's own qualifier, no rating and no prose, the same for every role.
                "earlyPromise",
                // worthItCount and placeCount: the top region's counts, recomputed for Lite over their own places.
                "worthItCount", "placeCount")),
        entry("BriefingWindow$WarningPlaceCount", Set.of(
                "covered", "regionName", "total", "warningId")),
        entry("BriefingWindow$Pick", Set.of(
                "averageRating", "detail", "headline", "kind", "locationId", "locationName", "regionName")),
        entry("BriefingWindow$Badge", Set.of(
                "detail", "eventTime", "facts", "label", "note", "rarityNote", "rarityRank", "safetyNote",
                "type")),
        entry("HotTopicFact", Set.of(
                "dir", "emphasis", "key", "optional", "value")),
        // lightAlignment, nearestHeight and eventTime (Map strip, 2026-10-27) were read: the window's one
        // representative station's HW/LW/NONE call, the nearest extreme's height and the station's own light
        // clock. Tide-table facts for the window, not a per-location rating or prose; forLite() strips them
        // as the tide at the light (Pro).
        entry("BriefingWindowTide", Set.of(
                "curve", "direction", "eventTime", "extremes", "heightAtWindow", "lightAlignment",
                "locationName", "nearestHeight", "nearestOffset", "nearestTime", "nearestType", "range",
                "rangeAnomaly", "seas", "state", "sunrisePosition", "sunsetPosition", "windowLevel",
                "windowPosition")),
        entry("BriefingWindowTide$Extreme", Set.of(
                "kind", "position", "time")),
        entry("LocationTideFact", Set.of(
                "locationId", "locationName", "nearestSolarOffsetPhrase", "tideAligned",
                "tideAlignmentQuality", "tideDirection", "tideFitPhrase", "tideHeight", "tideLevel",
                "tideOnTheLight", "tideShortfall", "tideState", "tideMatch", "tideGood")),
        entry("BriefingDayPeak", Set.of(
                "events", "regions", "verdict")),
        entry("BriefingDayPeak$PeakRegion", Set.of(
                "displayVerdict", "regionName", "targetType")),
        entry("AuroraTonightSummary", Set.of(
                "alertLevel", "clearLocationCount", "kp", "moonAboveHorizon", "moonIlluminationPct",
                "moonPhase", "moonRiseTime", "moonSetTime", "regions", "solarWindSpeedKmPerSec",
                "totalDarkSkyCount", "windowQuality")),
        entry("AuroraRegionSummary", Set.of(
                "bestBortleClass", "clearLocationCount", "glossDetail", "glossHeadline", "locations",
                "regionName", "regionTemperatureCelsius", "regionWeatherCode", "regionWindSpeedMs",
                "totalDarkSkyLocations", "verdict")),
        entry("AuroraLocationSlot", Set.of(
                "bortleClass", "clear", "cloudPercent", "locationName", "temperatureCelsius", "weatherCode",
                "windSpeedMs")),
        entry("AuroraTomorrowSummary", Set.of(
                "alertLevel", "label", "moonIlluminationPct", "moonPhase", "peakKp", "regions")),
        entry("HotTopic", Set.of(
                "date", "description", "detail", "eveningWindow", "eventTime", "eventType", "expandedDetail",
                "facts", "filterAction", "glance", "label", "liteDetail", "locationNames", "morningWindow", "note",
                "priority", "rarityNote", "regions", "safetyNote", "showerName", "surgeRun", "tideRun", "type")),
        entry("ExpandedHotTopicDetail", Set.of(
                "bluebellMetrics", "regionGroups", "tideMetrics")),
        entry("ExpandedHotTopicDetail$RegionGroup", Set.of(
                "glossDetail", "glossHeadline", "locations", "regionName", "verdict")),
        entry("ExpandedHotTopicDetail$LocationEntry", Set.of(
                "badge", "bluebellLocationMetrics", "locationName", "locationType", "tideLocationMetrics")),
        entry("ExpandedHotTopicDetail$BluebellLocationMetrics", Set.of(
                "exposure", "score", "summary")),
        entry("ExpandedHotTopicDetail$TideLocationMetrics", Set.of(
                "tidePreference")),
        entry("ExpandedHotTopicDetail$BluebellMetrics", Set.of(
                "bestScore", "qualityLabel", "scoringLocationCount")),
        entry("ExpandedHotTopicDetail$TideMetrics", Set.of(
                "lunarPhase", "sunriseAlignedCount", "sunsetAlignedCount", "tidalClassification")),
        entry("NlcWindow", Set.of(
                "azimuth", "end", "start")),
        entry("TideRunDay", Set.of(
                "aligned", "alignedEvent", "dayCount", "dayLabel",
                "dayNumber", "highWater", "locationName", "peak",
                "phrase", "range", "rangeAnomaly", "roster", "runEnd", "runLabel", "runStart", "seas", "sunrise",
                "sunset", "tides", "verdict")),
        entry("TideRunDay$Extreme", Set.of(
                "time", "type")),
        entry("TideRunDay$RosterAlignment", Set.of(
                "measured", "sunriseAligned", "sunsetAligned")),
        entry("SurgeRunDay", Set.of(
                "aligned", "axisLabels", "datumNote", "highWaterTime", "locationName", "peak", "peakTime",
                "phrase", "sunrise", "sunset", "surgeMetres", "verdict")),
        entry("GlanceLine", Set.of(
                "badge", "inFamily", "value", "weather")),
        entry("PlanRenderedEvent", Set.of(
                "date", "targetType")),
        entry("BigSeasDay", Set.of(
                "alignedEvent", "date", "daylightEnd", "daylightHighWater", "daylightStart", "gapMinutes",
                "gapSide", "hwTime", "otherWindows", "structures", "waveDirectionDeg", "waveHeightM",
                "wavePeriodS", "windowEnd", "windowStart")),
        entry("BigSeasStructure", Set.of(
                "aligned", "facesDeg", "hwTime", "label", "locationId", "structure", "waveDirectionDeg",
                "waveHeightM", "wavePeriodS")));
    }
}
