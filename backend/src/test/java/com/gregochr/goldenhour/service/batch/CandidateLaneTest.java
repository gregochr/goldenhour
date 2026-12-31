package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins {@link CandidateLane#resolve}: the lane depends on the place's types alone.
 */
class CandidateLaneTest {

    private static LocationEntity location(Set<LocationType> types) {
        LocationEntity loc = new LocationEntity();
        loc.setId(1L);
        loc.setName("Place");
        loc.setLocationType(types);
        return loc;
    }

    @ParameterizedTest(name = "{0} -> woodland lane {1}")
    @CsvSource({
        "WOODLAND,                    true",
        "WOODLAND LANDSCAPE,          false",
        "LANDSCAPE,                   false",
        "SEASCAPE,                    false"
    })
    @DisplayName("lane follows the types")
    void laneFollowsTheTypes(String types, boolean woodland) {
        Set<LocationType> set = Arrays.stream(types.trim().split(" "))
                .map(LocationType::valueOf)
                .collect(Collectors.toSet());

        assertThat(CandidateLane.resolve(location(set))).isEqualTo(new CandidateLane(woodland));
    }

    @Test
    @DisplayName("a place with no location type is an ordinary sky site")
    void siteWithNoLocationType_isAnOrdinarySkySite() {
        assertThat(CandidateLane.resolve(location(null))).isEqualTo(new CandidateLane(false));
    }
}
