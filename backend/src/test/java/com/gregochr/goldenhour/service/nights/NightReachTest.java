package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.DriveStatus;
import com.gregochr.goldenhour.model.ReachEntry;
import com.gregochr.goldenhour.service.DriveTimeRefreshJob;
import com.gregochr.goldenhour.service.ReachVerdictService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static com.gregochr.goldenhour.service.nights.NightFixtures.place;
import static com.gregochr.goldenhour.service.nights.NightFixtures.region;
import static org.assertj.core.api.Assertions.assertThat;

/** Drive tiers over the reader's reach, pinned to {@code ReachVerdictService}'s. */
class NightReachTest {

    @Test
    @DisplayName("the tiers and the roster margin are the ones the reach lens and drive job use")
    void agreement() {
        assertThat(NightReach.TIERS)
                .isEqualTo(ReflectionTestUtils.getField(ReachVerdictService.class, "TIERS"));
        assertThat(NightReach.ROSTER_VISIBILITY_MARGIN)
                .isEqualTo(ReflectionTestUtils.getField(DriveTimeRefreshJob.class, "ROSTER_VISIBILITY_MARGIN"));
    }

    @Test
    @DisplayName("a stored drive is compared with the tier inclusively; only UNROUTABLE is out without one")
    void inReach_rule() {
        NightReach reach = NightReach.home(List.of(
                new ReachEntry(1L, 45, 20, DriveStatus.MEASURED, null, null),
                new ReachEntry(2L, 46, 20, DriveStatus.MEASURED, null, null),
                new ReachEntry(3L, null, 20, DriveStatus.PENDING, null, null),
                new ReachEntry(4L, null, 20, DriveStatus.UNROUTABLE, null, null)));

        assertThat(reach.inReach(1L, 45)).isTrue();
        assertThat(reach.inReach(2L, 45)).isFalse();
        assertThat(reach.inReach(3L, 45)).isTrue();
        assertThat(reach.inReach(4L, 150)).isFalse();
        assertThat(reach.inReach(99L, 45)).isTrue();
        assertThat(reach.measured()).isTrue();
        assertThat(reach.minutes()).containsOnly(Map.entry(1L, 45), Map.entry(2L, 46));
    }

    @Test
    @DisplayName("no drive knowledge: nothing is measured")
    void none_unmeasured() {
        assertThat(NightReach.none().measured()).isFalse();
        assertThat(NightReach.none().minutes()).isEmpty();
    }

    @Test
    @DisplayName("away drives come from the base matrix, a measured base marking a missing place UNROUTABLE")
    void away_fromMatrix() {
        RegionEntity origin = region(7, "Lakes");
        origin.setDrivesMeasuredAt(Instant.parse("2027-03-01T00:00:00Z"));
        LocationEntity near = place(1, "Near", origin, 21.0, 3);
        LocationEntity unroutable = place(2, "Island", origin, 21.0, 3);
        near.setDriveTargetChangedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        unroutable.setDriveTargetChangedAt(LocalDateTime.of(2026, 1, 1, 0, 0));

        NightReach reach = NightReach.away(origin, Map.of(1L, 30), List.of(near, unroutable));

        assertThat(reach.inReach(1L, 45)).isTrue();
        assertThat(reach.inReach(2L, 150)).isFalse();
    }
}
