package com.gregochr.goldenhour.service.warnings;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.WarningDto;

/**
 * Pure serve-time helpers that say which PhotoCast regions a warning covers and what the Met Office region codes
 * mean. Nothing here is stored: the regions come from the covered location ids and the enabled-place map.
 */
final class WarningRegions {

    /** The sixteen NSWWS region codes and names, exactly as the Met Office feed writes them. */
    private static final Map<String, String> NSWWS_NAMES = Map.ofEntries(
            Map.entry("OS", "Orkney & Shetland"),
            Map.entry("HE", "Highlands & Eilean Siar"),
            Map.entry("GR", "Grampian"),
            Map.entry("TA", "Central, Tayside & Fife"),
            Map.entry("ST", "Strathclyde"),
            Map.entry("DG", "SW Scotland, Lothian Borders"),
            Map.entry("NI", "Northern Ireland"),
            Map.entry("WL", "Wales"),
            Map.entry("NW", "North West England"),
            Map.entry("NE", "North East England"),
            Map.entry("YH", "Yorkshire & Humber"),
            Map.entry("WM", "West Midlands"),
            Map.entry("EM", "East Midlands"),
            Map.entry("EE", "East of England"),
            Map.entry("SW", "South West England"),
            Map.entry("SE", "London & South East England"));

    private static final Comparator<WarningDto.Region> ORDER = Comparator
            .comparingInt(WarningDto.Region::placeCount).reversed()
            .thenComparing(WarningDto.Region::name)
            .thenComparingLong(WarningDto.Region::id);

    private WarningRegions() {
    }

    /**
     * The enabled regions holding the covered places.
     *
     * @param locationIds the covered location ids (may be null)
     * @param enabledById the enabled locations by id
     * @return regions (each with its covered and total enabled places), most places first, then name, then id;
     *         places without a usable region count in none
     */
    static List<WarningDto.Region> of(Collection<Long> locationIds, Map<Long, LocationEntity> enabledById) {
        if (locationIds == null) {
            return List.of();
        }
        Map<Long, String> names = new LinkedHashMap<>();
        Map<Long, Integer> counts = new LinkedHashMap<>();
        for (Long id : locationIds) {
            LocationEntity location = enabledById.get(id);
            RegionEntity region = location == null ? null : location.getRegion();
            if (!isShown(region)) {
                continue;
            }
            names.putIfAbsent(region.getId(), region.getName());
            counts.merge(region.getId(), 1, Integer::sum);
        }
        List<WarningDto.Region> out = new ArrayList<>();
        Map<Long, Integer> totals = totals(counts.keySet(), enabledById.values());
        counts.forEach((id, count) -> out.add(
                new WarningDto.Region(id, names.get(id), count, totals.getOrDefault(id, count))));
        out.sort(ORDER);
        return out;
    }

    /** Whether a region can be listed: it has an id and a name, and is enabled. */
    private static boolean isShown(RegionEntity region) {
        return region != null && region.getId() != null && region.getName() != null
                && !region.getName().isBlank() && region.isEnabled();
    }

    /** Every enabled place, covered or not, counted by region id for the regions asked about. */
    private static Map<Long, Integer> totals(Set<Long> regionIds, Collection<LocationEntity> enabled) {
        Map<Long, Integer> totals = new LinkedHashMap<>();
        for (LocationEntity location : enabled) {
            RegionEntity region = location == null ? null : location.getRegion();
            if (region != null && region.getId() != null && regionIds.contains(region.getId())) {
                totals.merge(region.getId(), 1, Integer::sum);
            }
        }
        return totals;
    }

    /**
     * The Met Office region names for region codes, in the same order.
     *
     * @param codes the region codes (may be null)
     * @return the names; an unknown code is passed through as received
     */
    static List<String> names(List<String> codes) {
        if (codes == null) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (String code : codes) {
            out.add(nameOf(code));
        }
        return out;
    }

    /**
     * The Met Office name for one region code.
     *
     * @param code the region code
     * @return the name, or the code as received when unknown
     */
    static String nameOf(String code) {
        if (code == null) {
            return null;
        }
        String name = NSWWS_NAMES.get(code.trim().toUpperCase(Locale.ROOT));
        return name == null ? code : name;
    }
}
