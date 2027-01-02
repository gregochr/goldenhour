package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;

/** Places and regions for the night tests. */
final class NightFixtures {

    private NightFixtures() {
    }

    static RegionEntity region(long id, String name) {
        RegionEntity region = RegionEntity.builder().id(id).name(name).enabled(true).build();
        return region;
    }

    static LocationEntity place(long id, String name, RegionEntity region, Double sqm, Integer bortle) {
        return LocationEntity.builder()
                .id(id)
                .name(name)
                .region(region)
                .skyBrightnessSqm(sqm)
                .bortleClass(bortle)
                .build();
    }
}
