package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AreaEntity;
import com.gregochr.goldenhour.entity.AreaKind;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.SubRegionLocationRow;
import com.gregochr.goldenhour.model.SubRegionState;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * {@link SubRegionRules}: every branch of the pure change-rule, standing, validation and view rules, on plain
 * values with exact expectations.
 */
class SubRegionRulesTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 10);
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 12, 10, 12, 0);
    private static final int LOCK_DAYS = 30;

    private static RegionEntity region(Long id, String name) {
        RegionEntity region = new RegionEntity();
        region.setId(id);
        region.setName(name);
        return region;
    }

    private static AreaEntity area(Long id, String name, RegionEntity region) {
        AreaEntity area = new AreaEntity();
        area.setId(id);
        area.setName(name);
        area.setKind(AreaKind.SUB_REGION);
        area.setRegion(region);
        return area;
    }

    private static SubRegionLocationRow member(Long areaId, String name, double lat, double lon) {
        return new SubRegionLocationRow(areaId, areaId * 100 + name.length(), name, lat, lon);
    }

    // --- the dates ---

    @Test
    @DisplayName("nextChangeOn is the later of grace + 1 and the stamp's day + lock days; null inputs constrain "
            + "nothing")
    void nextChangeOn_branches() {
        LocalDate grace = LocalDate.of(2026, 10, 31);
        assertThat(SubRegionRules.nextChangeOn(grace, LocalDateTime.of(2026, 11, 1, 10, 0), 30))
                .isEqualTo(LocalDate.of(2026, 12, 1));
        assertThat(SubRegionRules.nextChangeOn(grace, LocalDateTime.of(2026, 9, 1, 10, 0), 30))
                .isEqualTo(LocalDate.of(2026, 11, 1));
        assertThat(SubRegionRules.nextChangeOn(grace, null, 30)).isEqualTo(LocalDate.of(2026, 11, 1));
        assertThat(SubRegionRules.nextChangeOn(null, LocalDateTime.of(2026, 11, 1, 10, 0), 30))
                .isEqualTo(LocalDate.of(2026, 12, 1));
        assertThat(SubRegionRules.nextChangeOn(null, null, 30)).isNull();
    }

    @Test
    @DisplayName("isLocked is true only strictly before the first unlocked day")
    void isLocked_branches() {
        assertThat(SubRegionRules.isLocked(null, TODAY)).isFalse();
        assertThat(SubRegionRules.isLocked(TODAY.plusDays(1), TODAY)).isTrue();
        assertThat(SubRegionRules.isLocked(TODAY, TODAY)).isFalse();
        assertThat(SubRegionRules.isLocked(TODAY.minusDays(1), TODAY)).isFalse();
    }

    @Test
    @DisplayName("inGrace is true on the last grace day and false the day after, or with no grace started")
    void inGrace_branches() {
        assertThat(SubRegionRules.inGrace(null, TODAY)).isFalse();
        assertThat(SubRegionRules.inGrace(TODAY, TODAY)).isTrue();
        assertThat(SubRegionRules.inGrace(TODAY.minusDays(1), TODAY)).isFalse();
        assertThat(SubRegionRules.inGrace(TODAY.plusDays(1), TODAY)).isTrue();
    }

    // --- the standing ---

    @Test
    @DisplayName("a non-Lite reader is NOT_APPLICABLE whatever their picks and dates")
    void standing_notLite() {
        assertThat(SubRegionRules.standing(false, 2, TODAY, NOW, TODAY, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.Standing(SubRegionState.NOT_APPLICABLE, null, null));
    }

    @Test
    @DisplayName("a Lite reader with no picks is FIRST_CHOICE")
    void standing_firstChoice() {
        assertThat(SubRegionRules.standing(true, 0, TODAY, NOW, TODAY, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.Standing(SubRegionState.FIRST_CHOICE, null, null));
    }

    @Test
    @DisplayName("inside grace the reader is FREE_UNTIL the grace end")
    void standing_freeUntil() {
        assertThat(SubRegionRules.standing(true, 1, TODAY, NOW, TODAY, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.Standing(SubRegionState.FREE_UNTIL, TODAY, null));
    }

    @Test
    @DisplayName("after grace a stamp whose lock ends tomorrow is LOCKED until tomorrow")
    void standing_locked() {
        assertThat(SubRegionRules.standing(true, 1, TODAY.minusDays(1), LocalDateTime.of(2026, 11, 11, 10, 0), TODAY,
                LOCK_DAYS))
                .isEqualTo(new SubRegionRules.Standing(SubRegionState.LOCKED, null, LocalDate.of(2026, 12, 11)));
    }

    @Test
    @DisplayName("after grace a stamp whose lock ends today is OPEN")
    void standing_openOnTheLastLockDay() {
        assertThat(SubRegionRules.standing(true, 1, TODAY.minusDays(1), LocalDateTime.of(2026, 11, 10, 10, 0), TODAY,
                LOCK_DAYS))
                .isEqualTo(new SubRegionRules.Standing(SubRegionState.OPEN, null, null));
    }

    @Test
    @DisplayName("with no grace and no stamp the reader is OPEN")
    void standing_openWithNothingStamped() {
        assertThat(SubRegionRules.standing(true, 1, null, null, TODAY, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.Standing(SubRegionState.OPEN, null, null));
    }

    // --- the save outlook ---

    @Test
    @DisplayName("a first choice with no grace started would end grace today + grace days - 1")
    void saveOutlook_firstChoiceNoGrace() {
        assertThat(SubRegionRules.saveOutlook(SubRegionState.FIRST_CHOICE, null, TODAY, NOW, 7, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.SaveOutlook(LocalDate.of(2026, 12, 16), null));
    }

    @Test
    @DisplayName("a first choice inside a running grace keeps the existing end")
    void saveOutlook_firstChoiceRunningGrace() {
        assertThat(SubRegionRules.saveOutlook(SubRegionState.FIRST_CHOICE, LocalDate.of(2026, 12, 12), TODAY, NOW, 7,
                LOCK_DAYS))
                .isEqualTo(new SubRegionRules.SaveOutlook(LocalDate.of(2026, 12, 12), null));
    }

    @Test
    @DisplayName("a first choice after grace ended states the lock a save would start")
    void saveOutlook_firstChoiceGraceEnded() {
        assertThat(SubRegionRules.saveOutlook(SubRegionState.FIRST_CHOICE, LocalDate.of(2026, 12, 9), TODAY, NOW, 7,
                LOCK_DAYS))
                .isEqualTo(new SubRegionRules.SaveOutlook(null, LocalDate.of(2027, 1, 9)));
    }

    @Test
    @DisplayName("OPEN and FREE_UNTIL state the lock a save would start")
    void saveOutlook_openAndFreeUntil() {
        assertThat(SubRegionRules.saveOutlook(SubRegionState.OPEN, null, TODAY, NOW, 7, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.SaveOutlook(null, LocalDate.of(2027, 1, 9)));
        assertThat(SubRegionRules.saveOutlook(SubRegionState.FREE_UNTIL, LocalDate.of(2026, 12, 12), TODAY, NOW, 7,
                LOCK_DAYS))
                .isEqualTo(new SubRegionRules.SaveOutlook(null, LocalDate.of(2027, 1, 9)));
    }

    @Test
    @DisplayName("LOCKED and NOT_APPLICABLE state no prospective date")
    void saveOutlook_none() {
        assertThat(SubRegionRules.saveOutlook(SubRegionState.LOCKED, null, TODAY, NOW, 7, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.SaveOutlook(null, null));
        assertThat(SubRegionRules.saveOutlook(SubRegionState.NOT_APPLICABLE, null, TODAY, NOW, 7, LOCK_DAYS))
                .isEqualTo(new SubRegionRules.SaveOutlook(null, null));
    }

    // --- the shape of a request ---

    @Test
    @DisplayName("a null list, or an empty one when not allowed, is refused")
    void uniqueIds_nullAndEmpty() {
        assertThatThrownBy(() -> SubRegionRules.uniqueIds(null, 3, true))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("Choose at least one sub-region");
        assertThatThrownBy(() -> SubRegionRules.uniqueIds(List.of(), 3, false))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("Choose at least one sub-region");
        assertThat(SubRegionRules.uniqueIds(List.of(), 3, true)).isEmpty();
    }

    @Test
    @DisplayName("a null id and a repeated id are refused")
    void uniqueIds_nullIdAndDuplicate() {
        assertThatThrownBy(() -> SubRegionRules.uniqueIds(Arrays.asList(1L, null), 3, false))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("A sub-region id must not be null");
        assertThatThrownBy(() -> SubRegionRules.uniqueIds(List.of(1L, 2L, 1L), 3, false))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("Each sub-region may be chosen only once");
    }

    @Test
    @DisplayName("over the limit is refused with a singular or plural message; at the limit passes in order")
    void uniqueIds_limit() {
        assertThatThrownBy(() -> SubRegionRules.uniqueIds(List.of(1L, 2L), 1, false))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("Choose at most 1 sub-region");
        assertThatThrownBy(() -> SubRegionRules.uniqueIds(List.of(1L, 2L, 3L, 4L), 3, false))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("Choose at most 3 sub-regions");
        assertThat(SubRegionRules.uniqueIds(List.of(3L, 1L, 2L), 3, false)).containsExactly(3L, 1L, 2L);
    }

    // --- the views ---

    @Test
    @DisplayName("options group by region (case-insensitive by name), skip regionless areas, and carry the count "
            + "and the first two example names")
    void optionsOf_groupsSortsAndExamples() {
        RegionEntity zeta = region(2L, "zeta Coast");
        RegionEntity alpha = region(1L, "Alpha Hills");
        AreaEntity b = area(11L, "bravo", zeta);
        AreaEntity a2 = area(12L, "Beta", alpha);
        AreaEntity a1 = area(13L, "alpha", alpha);
        AreaEntity orphan = area(14L, "Orphan", null);
        Map<Long, List<SubRegionLocationRow>> members = Map.of(
                12L, List.of(member(12L, "delta", 1, 1), member(12L, "Charlie", 1, 1), member(12L, "echo", 1, 1)),
                11L, List.of(member(11L, "solo", 1, 1)));

        List<SubRegionState.RegionOptions> out = SubRegionRules.optionsOf(List.of(b, a2, orphan, a1), members);

        assertThat(out).containsExactly(
                new SubRegionState.RegionOptions(1L, "Alpha Hills", List.of(
                        new SubRegionState.Option(13L, "alpha", 0, List.of()),
                        new SubRegionState.Option(12L, "Beta", 3, List.of("Charlie", "delta")))),
                new SubRegionState.RegionOptions(2L, "zeta Coast", List.of(
                        new SubRegionState.Option(11L, "bravo", 1, List.of("solo")))));
    }

    @Test
    @DisplayName("suggestions are the nearest sub-regions by member centroid, ties by name, memberless skipped, "
            + "capped at the limit")
    void nearestToHome_ordersByCentroidThenName() {
        AreaEntity near = area(1L, "Near", null);
        AreaEntity twinB = area(2L, "Bravo twin", null);
        AreaEntity twinA = area(3L, "Alpha twin", null);
        AreaEntity far = area(4L, "Far", null);
        AreaEntity empty = area(5L, "Empty", null);
        Map<Long, List<SubRegionLocationRow>> members = Map.of(
                1L, List.of(member(1L, "n", 55.0, -1.6)),
                2L, List.of(member(2L, "b1", 55.6, -1.6)),
                3L, List.of(member(3L, "a1", 55.6, -1.6)),
                4L, List.of(member(4L, "f", 57.0, -3.0)));

        assertThat(SubRegionRules.nearestToHome(List.of(far, twinB, empty, near, twinA), members, 55.0, -1.6, 3))
                .containsExactly(1L, 3L, 2L);
        assertThat(SubRegionRules.nearestToHome(List.of(far, twinB, empty, near, twinA), members, 55.0, -1.6, 2))
                .containsExactly(1L, 3L);
    }

    @Test
    @DisplayName("the region name is null for an area with no region")
    void regionName_branches() {
        assertThat(SubRegionRules.regionName(area(1L, "A", region(9L, "North")))).isEqualTo("North");
        assertThat(SubRegionRules.regionName(area(1L, "A", null))).isNull();
    }
}
