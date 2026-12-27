package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.exception.InvalidParkingSpotException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Unit tests for the parsing and placement rules of {@link ParkingSpot}. */
class ParkingSpotTest {

    private static final double PIN_LAT = 55.0;
    private static final double PIN_LON = -1.5;

    private static ParkingSpot spot(String name, Double lat, Double lon, String when, Integer walk) {
        return new ParkingSpot(name, lat, lon, when, walk);
    }

    private static ParkingSpot at(String name, double lat) {
        return spot(name, lat, PIN_LON, null, null);
    }

    /** The index of the refused row, for a list whose second spot is wrong. */
    private static void refusesRow(int row, List<ParkingSpot> list, String words) {
        assertThatThrownBy(() -> ParkingSpot.parseList(list))
                .isInstanceOfSatisfying(InvalidParkingSpotException.class, e -> {
                    assertThat(e.spotIndex()).isEqualTo(row);
                    assertThat(e.getMessage()).contains(words);
                });
    }

    @Nested
    @DisplayName("parseList")
    class Parse {

        @Test
        @DisplayName("trims names and notes and reads a blank note as none")
        void trims() {
            assertThat(ParkingSpot.parseList(List.of(spot(" Example Bay ", 55.0, -1.5, "  ", null))))
                    .containsExactly(spot("Example Bay", 55.0, -1.5, null, null));
        }

        @Test
        @DisplayName("four spots are accepted and a fifth is refused")
        void fourAtMost() {
            List<ParkingSpot> four = List.of(at("a", 55.01), at("b", 55.02), at("c", 55.03), at("d", 55.04));
            assertThat(ParkingSpot.parseList(four)).hasSize(4);
            List<ParkingSpot> five = new java.util.ArrayList<>(four);
            five.add(at("e", 55.05));
            assertThatThrownBy(() -> ParkingSpot.parseList(five)).hasMessageContaining("at most 4");
        }

        @Test
        @DisplayName("a null entry and a blank name are refused on their own row")
        void needsAName() {
            refusesRow(1, Arrays.asList(at("a", 55.01), null), "needs a name");
            refusesRow(1, List.of(at("a", 55.01), spot(" ", 55.0, -1.5, null, null)), "needs a name");
            assertThatThrownBy(() -> ParkingSpot.parseList(Collections.singletonList(null)))
                    .isInstanceOf(InvalidParkingSpotException.class);
        }

        @Test
        @DisplayName("a name of 120 characters passes and 121 is refused")
        void nameLength() {
            assertThatCode(() -> ParkingSpot.parseList(List.of(at("x".repeat(120), 55.0))))
                    .doesNotThrowAnyException();
            refusesRow(0, List.of(at("x".repeat(121), 55.0)), "at most 120");
        }

        @Test
        @DisplayName("a note of 80 characters passes and 81 is refused")
        void noteLength() {
            assertThatCode(() -> ParkingSpot.parseList(List.of(spot("a", 55.0, -1.5, "y".repeat(80), null))))
                    .doesNotThrowAnyException();
            refusesRow(0, List.of(spot("a", 55.0, -1.5, "y".repeat(81), null)), "at most 80");
        }

        @ParameterizedTest
        @CsvSource({"-1", "181"})
        @DisplayName("a walk outside 0 to 180 is refused")
        void walkOutOfRange(int walk) {
            refusesRow(0, List.of(spot("a", 55.0, -1.5, null, walk)), "between 0 and 180");
        }

        @ParameterizedTest
        @CsvSource({"0", "180"})
        @DisplayName("a walk of 0 or 180 is accepted")
        void walkBoundaries(int walk) {
            assertThat(ParkingSpot.parseList(List.of(spot("a", 55.0, -1.5, null, walk))))
                    .extracting(ParkingSpot::walkMinutes).containsExactly(walk);
        }

        @Test
        @DisplayName("a missing or impossible coordinate is refused")
        void coordinates() {
            refusesRow(0, List.of(spot("a", null, -1.5, null, null)), "latitude and a longitude");
            refusesRow(0, List.of(spot("a", 55.0, null, null, null)), "latitude and a longitude");
            refusesRow(0, List.of(spot("a", 91.0, -1.5, null, null)), "out of range");
            refusesRow(0, List.of(spot("a", 55.0, 181.0, null, null)), "out of range");
            refusesRow(0, List.of(spot("a", Double.NaN, -1.5, null, null)), "out of range");
        }
    }

    @Nested
    @DisplayName("requireFits")
    class Fits {

        private final DrivePoint main = new DrivePoint("Example car park", 55.02, PIN_LON);

        @Test
        @DisplayName("24.9 km from the pin fits and 25.1 km does not")
        void rangeFromPin() {
            // One degree of latitude is about 111.2 km.
            assertThatCode(() -> ParkingSpot.requireFits(List.of(at("a", PIN_LAT + 0.224)), PIN_LAT, PIN_LON, null))
                    .doesNotThrowAnyException();
            assertThatThrownBy(() -> ParkingSpot.requireFits(List.of(at("a", PIN_LAT + 0.2258)), PIN_LAT, PIN_LON,
                    null)).hasMessageContaining("25 km").hasMessageContaining("'a'");
        }

        @Test
        @DisplayName("two spots may not share a name, whatever the case")
        void duplicateNames() {
            assertThatThrownBy(() -> ParkingSpot.requireFits(List.of(at("Example Bay", 55.01),
                    at("example bay", 55.03)), PIN_LAT, PIN_LON, null))
                    .isInstanceOfSatisfying(InvalidParkingSpotException.class,
                            e -> assertThat(e.spotIndex()).isEqualTo(1));
        }

        @Test
        @DisplayName("a spot may not take the main spot's name or its exact coordinates")
        void mainSpot() {
            assertThatThrownBy(() -> ParkingSpot.requireFits(List.of(at("example CAR park", 55.01)), PIN_LAT,
                    PIN_LON, main)).hasMessageContaining("different name");
            assertThatThrownBy(() -> ParkingSpot.requireFits(List.of(at("b", 55.02)), PIN_LAT, PIN_LON, main))
                    .hasMessageContaining("main spot's coordinates");
            assertThatCode(() -> ParkingSpot.requireFits(List.of(at("b", 55.0201)), PIN_LAT, PIN_LON, main))
                    .doesNotThrowAnyException();
        }

        @Test
        @DisplayName("with no main spot, a spot may sit on the pin and use any name")
        void noMain() {
            assertThatCode(() -> ParkingSpot.requireFits(List.of(at("Example car park", PIN_LAT)), PIN_LAT,
                    PIN_LON, null)).doesNotThrowAnyException();
        }
    }
}
