package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.service.ReachService;
import com.gregochr.goldenhour.service.RegionDriveDurationService;
import com.gregochr.goldenhour.service.RegionService;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

/** Resolves an away origin and the reader's drives from it, or from home. */
@Component
class NightReachResolver {

    private final ReachService reachService;
    private final RegionService regionService;
    private final RegionDriveDurationService regionDriveDurationService;

    NightReachResolver(ReachService reachService, RegionService regionService,
            RegionDriveDurationService regionDriveDurationService) {
        this.reachService = reachService;
        this.regionService = regionService;
        this.regionDriveDurationService = regionDriveDurationService;
    }

    /**
     * The away origin region.
     *
     * @param id the region id, or null for home
     * @return the region, or null for home
     * @throws IllegalArgumentException if the region has no base
     * @throws NoSuchElementException   if there is no such enabled region
     */
    RegionEntity origin(Long id) {
        if (id == null) {
            return null;
        }
        RegionEntity origin = regionService.findById(id);
        if (!origin.isEnabled()) {
            throw new NoSuchElementException("No region with id " + id);
        }
        if (!RegionDriveDurationService.hasBase(origin)) {
            throw new IllegalArgumentException("Region " + origin.getName() + " has no base to plan from");
        }
        return origin;
    }

    /** The drives for a Pro reader. */
    NightReach reach(Authentication auth, RegionEntity origin, List<LocationEntity> roster) {
        if (origin == null) {
            return NightReach.home(reachService.getReach(auth));
        }
        return NightReach.away(origin,
                regionDriveDurationService.getMatrix().getOrDefault(origin.getId(), Map.of()), roster);
    }
}
