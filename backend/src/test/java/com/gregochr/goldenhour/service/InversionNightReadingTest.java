package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.service.InversionV2TestSupport.H;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The clear-night reading behind {@link InversionScoreCalculatorV2}, one branch per case. The slot is 07:00 on
 * 15 October 2025, so local midnight is 23:00 UTC on the 14th and the night hours here start at 21:00 on the
 * 14th.
 */
class InversionNightReadingTest {

    private static final LocalDateTime EVENING = LocalDateTime.of(2025, 10, 14, 21, 0);

    private static InversionProfile withNight(List<InversionProfile.Hour> night) {
        return new InversionProfile(54.5, -3.1, 100.0, 100, InversionV2TestSupport.SLOT, List.of(), night);
    }

    /** {@code count} consecutive night hours from 21:00, each with the same mid, high and low cloud. */
    private static List<InversionProfile.Hour> hours(int count, Integer mid, Integer high, Integer low,
            Double vis) {
        List<InversionProfile.Hour> hours = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            hours.add(H.on(EVENING.plusHours(i)).mid(mid).high(high).low(low).vis(vis).build());
        }
        return hours;
    }

    @Nested
    @DisplayName("of: the night's mean measure and mean mid cloud")
    class Of {

        @Test
        @DisplayName("no night hours at all is no night data")
        void nullNightHours() {
            assertThat(InversionNightReading.of(withNight(null))).isNull();
        }

        @Test
        @DisplayName("no slot time is no night data")
        void nullSlotTime() {
            InversionProfile noSlot = new InversionProfile(54.5, -3.1, 100.0, 100, null, List.of(),
                    hours(8, 10, 20, 0, 10000.0));

            assertThat(InversionNightReading.of(noSlot)).isNull();
        }

        @Test
        @DisplayName("five counted hours is too few; six is enough")
        void sixHoursAreNeeded() {
            assertThat(InversionNightReading.of(withNight(hours(5, 10, 20, 0, 10000.0)))).isNull();

            InversionNightReading six = InversionNightReading.of(withNight(hours(6, 10, 20, 0, 10000.0)));

            assertThat(six.percent()).isEqualTo(10.0);
            assertThat(six.midPercent()).isEqualTo(10.0);
        }

        @Test
        @DisplayName("hours without mid cloud, or without high cloud, are not counted")
        void incompleteHoursAreNotCounted() {
            List<InversionProfile.Hour> night = new ArrayList<>(hours(5, 10, 20, 0, 10000.0));
            night.add(H.on(EVENING.plusHours(5)).mid(null).high(20).build());
            night.add(H.on(EVENING.plusHours(6)).mid(10).high(null).build());

            assertThat(InversionNightReading.of(withNight(night))).isNull();
        }

        @Test
        @DisplayName("hours that all fall at or after local midnight are a half night: no night data")
        void halfNight() {
            List<InversionProfile.Hour> night = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                night.add(H.on(LocalDateTime.of(2025, 10, 14, 23, 0).plusHours(i)).mid(10).high(20).build());
            }

            assertThat(InversionNightReading.of(withNight(night))).isNull();
        }

        @Test
        @DisplayName("one hour before local midnight is enough to make it a night")
        void oneHourBeforeMidnight() {
            List<InversionProfile.Hour> night = new ArrayList<>();
            night.add(H.on(LocalDateTime.of(2025, 10, 14, 22, 0)).mid(10).high(20).low(0).vis(10000.0).build());
            for (int i = 0; i < 5; i++) {
                night.add(H.on(LocalDateTime.of(2025, 10, 14, 23, 0).plusHours(i)).mid(10).high(20).low(0)
                        .vis(10000.0).build());
            }

            assertThat(InversionNightReading.of(withNight(night)).percent()).isEqualTo(10.0);
        }

        @Test
        @DisplayName("high cloud counts for half: mid 10 and high 80 measure 40")
        void highCloudIsHalfWeighted() {
            InversionNightReading reading = InversionNightReading.of(withNight(hours(6, 10, 80, 0, 10000.0)));

            assertThat(reading.percent()).isEqualTo(40.0);
            assertThat(reading.midPercent()).isEqualTo(10.0);
        }

        @Test
        @DisplayName("mid cloud above the weighted high cloud is the measure")
        void midCloudDominates() {
            assertThat(InversionNightReading.of(withNight(hours(6, 60, 80, 0, 10000.0))).percent())
                    .isEqualTo(60.0);
        }

        @Test
        @DisplayName("a low deck over visibility of exactly 5000 m is a lid and is the measure")
        void lidAtTheVisibilityLine() {
            assertThat(InversionNightReading.of(withNight(hours(6, 10, 20, 60, 5000.0))).percent())
                    .isEqualTo(60.0);
        }

        @Test
        @DisplayName("low cloud with visibility under 5000 m is the fog itself, not a lid")
        void poorVisibilityIsNotALid() {
            assertThat(InversionNightReading.of(withNight(hours(6, 10, 20, 60, 4999.0))).percent())
                    .isEqualTo(10.0);
        }

        @Test
        @DisplayName("no visibility reading, or no low cloud reading, means no lid")
        void missingReadingsMeanNoLid() {
            assertThat(InversionNightReading.of(withNight(hours(6, 10, 20, 60, null))).percent())
                    .isEqualTo(10.0);
            assertThat(InversionNightReading.of(withNight(hours(6, 10, 20, null, 10000.0))).percent())
                    .isEqualTo(10.0);
        }

        @Test
        @DisplayName("the mean is of the unrounded hourly measures: three lids of 60 and three hours of 10 give 35")
        void meanOfHourlyMeasures() {
            List<InversionProfile.Hour> night = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                night.add(H.on(EVENING.plusHours(i)).mid(10).high(20).low(i < 3 ? 60 : 0).vis(10000.0).build());
            }

            InversionNightReading reading = InversionNightReading.of(withNight(night));

            assertThat(reading.percent()).isEqualTo(35.0);
            assertThat(reading.midPercent()).isEqualTo(10.0);
        }

        @Test
        @DisplayName("the mid mean is over the counted hours only, and is not rounded")
        void midMeanIsUnrounded() {
            List<InversionProfile.Hour> night = new ArrayList<>(hours(6, 10, 20, 0, 10000.0));
            night.set(0, H.on(EVENING).mid(11).high(20).low(0).vis(10000.0).build());
            night.add(H.on(EVENING.plusHours(6)).mid(null).high(99).build());

            InversionNightReading reading = InversionNightReading.of(withNight(night));

            assertThat(reading.midPercent()).isEqualTo(61.0 / 6);
            assertThat(reading.percent()).isEqualTo(61.0 / 6);
        }
    }

    @Nested
    @DisplayName("calm: wind of at most 3.0 m/s in at least half the hours that have a reading")
    class Calm {

        private InversionProfile winds(Double... speeds) {
            List<InversionProfile.Hour> night = new ArrayList<>();
            for (int i = 0; i < speeds.length; i++) {
                night.add(H.on(EVENING.plusHours(i)).wind(speeds[i]).build());
            }
            return withNight(night);
        }

        @Test
        @DisplayName("no night hours: not calm")
        void noHours() {
            assertThat(InversionNightReading.calm(winds())).isFalse();
        }

        @Test
        @DisplayName("hours with no wind reading: not calm")
        void noReadings() {
            assertThat(InversionNightReading.calm(winds(null, null))).isFalse();
        }

        @Test
        @DisplayName("exactly half calm is calm")
        void halfIsCalm() {
            assertThat(InversionNightReading.calm(winds(1.0, 9.0))).isTrue();
        }

        @Test
        @DisplayName("under half calm is not calm")
        void underHalf() {
            assertThat(InversionNightReading.calm(winds(1.0, 9.0, 9.0))).isFalse();
        }

        @Test
        @DisplayName("a wind of exactly 3.0 m/s is calm; 3.1 is not")
        void windBoundary() {
            assertThat(InversionNightReading.calm(winds(3.0))).isTrue();
            assertThat(InversionNightReading.calm(winds(3.1))).isFalse();
        }

        @Test
        @DisplayName("hours with no reading are left out of the count")
        void nullsAreExcluded() {
            assertThat(InversionNightReading.calm(winds(null, null, null, 1.0))).isTrue();
        }
    }

    @Nested
    @DisplayName("moist: a valley gap of at most 1.0 degC in at least one night hour")
    class Moist {

        private InversionProfile gaps(Double[]... tempDew) {
            List<InversionProfile.Hour> night = new ArrayList<>();
            for (int i = 0; i < tempDew.length; i++) {
                night.add(H.on(EVENING.plusHours(i)).t2(tempDew[i][0]).dew(tempDew[i][1]).build());
            }
            return withNight(night);
        }

        @Test
        @DisplayName("no night hours: not moist")
        void noHours() {
            assertThat(InversionNightReading.moist(gaps())).isFalse();
        }

        @Test
        @DisplayName("a gap of exactly 1.0 degC is moist")
        void gapAtTheLine() {
            assertThat(InversionNightReading.moist(gaps(new Double[] {8.0, 7.0}))).isTrue();
        }

        @Test
        @DisplayName("a gap of 1.5 degC is not moist")
        void gapAboveTheLine() {
            assertThat(InversionNightReading.moist(gaps(new Double[] {8.0, 6.5}))).isFalse();
        }

        @Test
        @DisplayName("one moist hour among dry ones is enough")
        void oneHourIsEnough() {
            assertThat(InversionNightReading.moist(gaps(new Double[] {8.0, 3.0}, new Double[] {8.0, 7.5})))
                    .isTrue();
        }

        @Test
        @DisplayName("an hour with no temperature, or no dew point, is skipped")
        void nullReadingsAreSkipped() {
            assertThat(InversionNightReading.moist(gaps(new Double[] {null, 7.0}, new Double[] {8.0, null})))
                    .isFalse();
        }
    }
}
