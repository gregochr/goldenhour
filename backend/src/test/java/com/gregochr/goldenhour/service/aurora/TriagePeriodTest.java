package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.SolarService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZonedDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Which whole hours a {@link TriagePeriod} reads, on fixed instants.
 */
class TriagePeriodTest {

    private static final TonightWindow NIGHT = night("2027-01-14T17:07:00Z", "2027-01-15T06:25:00Z");

    @Test
    @DisplayName("from before dusk: the whole hours after a 17:07 dusk, stopping before dawn")
    void restOfNight_beforeDusk_startsAtTheNextWholeHourAndStopsBeforeDawn() {
        assertThat(TriagePeriod.restOfNight(at("2027-01-14T06:00:00Z"), NIGHT).hours()).containsExactly(
                at("2027-01-14T18:00:00Z"), at("2027-01-14T19:00:00Z"), at("2027-01-14T20:00:00Z"),
                at("2027-01-14T21:00:00Z"), at("2027-01-14T22:00:00Z"), at("2027-01-14T23:00:00Z"),
                at("2027-01-15T00:00:00Z"), at("2027-01-15T01:00:00Z"), at("2027-01-15T02:00:00Z"),
                at("2027-01-15T03:00:00Z"), at("2027-01-15T04:00:00Z"), at("2027-01-15T05:00:00Z"),
                at("2027-01-15T06:00:00Z"));
    }

    @Test
    @DisplayName("a dusk exactly on the hour is read; a dawn exactly on the hour is not")
    void fromDusk_onTheHour_duskIncludedDawnExcluded() {
        assertThat(TriagePeriod.fromDusk(at("2027-01-14T17:00:00Z"), at("2027-01-14T19:00:00Z")).hours())
                .containsExactly(at("2027-01-14T17:00:00Z"), at("2027-01-14T18:00:00Z"));
    }

    @Test
    @DisplayName("inside the night the running hour is read, and hours already past are not")
    void restOfNight_insideTheNight_startsAtTheRunningHour() {
        assertThat(TriagePeriod.restOfNight(at("2027-01-14T23:20:00Z"), NIGHT).hours()).containsExactly(
                at("2027-01-14T23:00:00Z"), at("2027-01-15T00:00:00Z"), at("2027-01-15T01:00:00Z"),
                at("2027-01-15T02:00:00Z"), at("2027-01-15T03:00:00Z"), at("2027-01-15T04:00:00Z"),
                at("2027-01-15T05:00:00Z"), at("2027-01-15T06:00:00Z"));
    }

    @Test
    @DisplayName("at dusk itself the night has opened, so the running hour is read")
    void restOfNight_atDusk_readsTheRunningHour() {
        assertThat(TriagePeriod.restOfNight(at("2027-01-14T17:07:00Z"), NIGHT).hours())
                .first().isEqualTo(at("2027-01-14T17:00:00Z"));
    }

    @Test
    @DisplayName("a night with no whole hour reads the hour containing the start")
    void fromDusk_noWholeHour_readsTheHourContainingDusk() {
        assertThat(TriagePeriod.fromDusk(at("2027-06-20T23:10:00Z"), at("2027-06-20T23:50:00Z")).hours())
                .containsExactly(at("2027-06-20T23:00:00Z"));
    }

    @Test
    @DisplayName("a real-time alert reads the running hour and the next six")
    void comingHours_farFromDawn_readsSevenHours() {
        assertThat(TriagePeriod.comingHours(at("2027-01-14T18:20:00Z"), NIGHT.dawn().toInstant()).hours())
                .containsExactly(at("2027-01-14T18:00:00Z"), at("2027-01-14T19:00:00Z"),
                        at("2027-01-14T20:00:00Z"), at("2027-01-14T21:00:00Z"), at("2027-01-14T22:00:00Z"),
                        at("2027-01-14T23:00:00Z"), at("2027-01-15T00:00:00Z"));
    }

    @Test
    @DisplayName("a real-time alert at 02:00 stops at dawn")
    void comingHours_nearDawn_stopsAtDawn() {
        assertThat(TriagePeriod.comingHours(at("2027-01-15T02:00:00Z"), NIGHT.dawn().toInstant()).hours())
                .containsExactly(at("2027-01-15T02:00:00Z"), at("2027-01-15T03:00:00Z"),
                        at("2027-01-15T04:00:00Z"), at("2027-01-15T05:00:00Z"), at("2027-01-15T06:00:00Z"));
    }

    @Test
    @DisplayName("midsummer at Durham still reads at least one hour, all before dawn")
    void restOfNight_midsummer_readsAtLeastOneHour() {
        AuroraNightWindows windows = new AuroraNightWindows(new SolarService());
        TonightWindow night = windows.forDate(LocalDate.of(2027, 6, 21));

        assertThat(TriagePeriod.restOfNight(night.dusk().toInstant().minusSeconds(3600), night).hours())
                .isNotEmpty()
                .allSatisfy(hour -> assertThat(hour).isBefore(night.dawn().toInstant()));
    }

    private static TonightWindow night(String dusk, String dawn) {
        return new TonightWindow(ZonedDateTime.parse(dusk), ZonedDateTime.parse(dawn));
    }

    private static Instant at(String instant) {
        return Instant.parse(instant);
    }
}
