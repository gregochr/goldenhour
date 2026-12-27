package com.gregochr.goldenhour.service.warnings;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.WarningDto;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Tests the serve-time region grouping and Met Office region-name table. */
class WarningRegionsTest {

    private static RegionEntity region(Long id, String name, boolean enabled) {
        RegionEntity r = new RegionEntity();
        r.setId(id);
        r.setName(name);
        r.setEnabled(enabled);
        return r;
    }

    private static LocationEntity place(long id, RegionEntity region) {
        LocationEntity l = new LocationEntity();
        l.setId(id);
        l.setRegion(region);
        return l;
    }

    private static Map<Long, LocationEntity> byId(LocationEntity... places) {
        Map<Long, LocationEntity> map = new LinkedHashMap<>();
        for (LocationEntity p : places) {
            map.put(p.getId(), p);
        }
        return map;
    }

    @Test
    @DisplayName("places are grouped by region id, most places first, then name, then id")
    void groupsAndOrders() {
        RegionEntity lakes = region(1L, "Lake District", true);
        RegionEntity north = region(2L, "Northumberland", true);
        RegionEntity alpha = region(4L, "Alpha", true);
        RegionEntity alphaTwin = region(3L, "Alpha", true);
        Map<Long, LocationEntity> map = byId(place(10, lakes), place(11, lakes), place(12, north),
                place(13, alpha), place(14, alphaTwin), place(15, lakes), place(16, lakes), place(17, north));

        List<WarningDto.Region> out = WarningRegions.of(List.of(10L, 12L, 13L, 14L, 11L, 15L), map);

        assertThat(out).containsExactly(
                new WarningDto.Region(1L, "Lake District", 3, 4),
                new WarningDto.Region(3L, "Alpha", 1, 1),
                new WarningDto.Region(4L, "Alpha", 1, 1),
                new WarningDto.Region(2L, "Northumberland", 1, 2));
    }

    @Test
    @DisplayName("a tie on count is broken by name before id")
    void tieBrokenByName() {
        Map<Long, LocationEntity> map = byId(place(1, region(9L, "Beta", true)), place(2, region(1L, "Zulu", true)));

        assertThat(WarningRegions.of(List.of(1L, 2L), map)).extracting(WarningDto.Region::name)
                .containsExactly("Beta", "Zulu");
    }

    @Test
    @DisplayName("a place with no region, a blank or null name, a disabled region or an unknown id counts nowhere")
    void skipsUnusable() {
        Map<Long, LocationEntity> map = byId(place(1, null), place(2, region(5L, null, true)),
                place(3, region(6L, "  ", true)), place(4, region(7L, "Off", false)),
                place(5, region(null, "No Id", true)), place(6, region(8L, "On", true)));

        List<WarningDto.Region> out = WarningRegions.of(List.of(1L, 2L, 3L, 4L, 5L, 6L, 99L), map);

        assertThat(out).containsExactly(new WarningDto.Region(8L, "On", 1, 1));
    }

    @Test
    @DisplayName("totalPlaces counts every enabled place in the region, covered or not, and nothing else")
    void totalPlacesIsTheWholeEnabledRegion() {
        RegionEntity lakes = region(1L, "Lake District", true);
        RegionEntity other = region(2L, "Elsewhere", true);
        Map<Long, LocationEntity> map = byId(place(1, lakes), place(2, lakes), place(3, lakes), place(4, other),
                place(5, null));

        assertThat(WarningRegions.of(List.of(1L), map))
                .containsExactly(new WarningDto.Region(1L, "Lake District", 1, 3));
    }

    @Test
    @DisplayName("the region name is exactly RegionEntity.getName(), which the client roster joins on")
    void nameIsTheRegionEntityName() {
        RegionEntity named = region(1L, "Northumberland & Tyneside", true);

        assertThat(WarningRegions.of(List.of(1L), byId(place(1, named))))
                .extracting(WarningDto.Region::name).containsExactly(named.getName());
    }

    @Test
    @DisplayName("empty or null coverage gives no regions")
    void emptyInput() {
        assertThat(WarningRegions.of(List.of(), Map.of())).isEmpty();
        assertThat(WarningRegions.of(null, Map.of())).isEmpty();
    }

    @Test
    @DisplayName("a region onboarded later appears with no code change")
    void newRegionAppears() {
        Map<Long, LocationEntity> map = byId(place(1, region(999L, "Brand New Region", true)));

        assertThat(WarningRegions.of(List.of(1L), map))
                .containsExactly(new WarningDto.Region(999L, "Brand New Region", 1, 1));
    }

    @Test
    @DisplayName("every one of the sixteen NSWWS codes maps to its name")
    void allCodes() {
        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("OS", "Orkney & Shetland");
        expected.put("HE", "Highlands & Eilean Siar");
        expected.put("GR", "Grampian");
        expected.put("TA", "Central, Tayside & Fife");
        expected.put("ST", "Strathclyde");
        expected.put("DG", "SW Scotland, Lothian Borders");
        expected.put("NI", "Northern Ireland");
        expected.put("WL", "Wales");
        expected.put("NW", "North West England");
        expected.put("NE", "North East England");
        expected.put("YH", "Yorkshire & Humber");
        expected.put("WM", "West Midlands");
        expected.put("EM", "East Midlands");
        expected.put("EE", "East of England");
        expected.put("SW", "South West England");
        expected.put("SE", "London & South East England");

        assertThat(WarningRegions.names(List.copyOf(expected.keySet()))).containsExactlyElementsOf(
                expected.values());
    }

    @Test
    @DisplayName("a lower-case code matches, an unknown code passes through as received, null is empty")
    void namesEdgeCases() {
        assertThat(WarningRegions.names(List.of(" ne ", "ZZ", "zz"))).containsExactly("North East England",
                "ZZ", "zz");
        assertThat(WarningRegions.names(Arrays.asList("NE", null))).containsExactly("North East England", null);
        assertThat(WarningRegions.names(null)).isEmpty();
    }

    @Test
    @DisplayName("the table agrees with the name the recorded Met Office feeds give for each code")
    void tableMatchesRecordedFeeds() throws IOException {
        ObjectMapper mapper = new ObjectMapper();
        int seen = 0;
        for (String file : List.of("issued.json", "updated-1.json")) {
            try (InputStream in = getClass().getResourceAsStream("/warnings/real/" + file)) {
                assertThat(in).isNotNull();
                for (JsonNode feature : mapper.readTree(in).path("features")) {
                    for (JsonNode area : feature.path("properties").path("affectedAreas")) {
                        String code = area.path("regionCode").asText();
                        assertThat(WarningRegions.nameOf(code)).as(code).isEqualTo(area.path("regionName").asText());
                        seen++;
                    }
                }
            }
        }
        assertThat(seen).isPositive();
    }

    @Test
    @DisplayName("the total is counted by region id alone, and an id that maps to no place is ignored")
    void totalsByIdAlone() {
        Map<Long, LocationEntity> map = byId(place(1, region(1L, "Lakes", true)), place(2, region(1L, " ", true)),
                place(3, region(1L, "Lakes", false)));
        map.put(4L, null);

        assertThat(WarningRegions.of(List.of(1L, 2L, 3L, 4L), map))
                .containsExactly(new WarningDto.Region(1L, "Lakes", 1, 3));
    }
}
