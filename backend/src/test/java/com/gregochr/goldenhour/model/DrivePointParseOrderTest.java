package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.stream.Stream;

import org.junit.jupiter.params.provider.Arguments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Which refusal {@link DrivePoint#parse} gives when more than one rule is broken, and what it makes of the
 * awkward things that can be pasted into the name and coordinate fields.
 */
class DrivePointParseOrderTest {

    private static final String TOGETHER = "A drive point needs a name, a latitude and a longitude together";
    private static final String TOO_LONG = "A drive point name must be at most 120 characters";
    private static final String OUT_OF_RANGE = "Drive point coordinates are out of range";

    private static void assertRefused(String name, Double lat, Double lon, String message) {
        assertThatThrownBy(() -> DrivePoint.parse(name, lat, lon))
                .isExactlyInstanceOf(IllegalArgumentException.class)
                .hasMessage(message);
    }

    @Test
    @DisplayName("a missing part is reported before a long name, and a long name before a bad coordinate")
    void refusalOrder() {
        String longName = "x".repeat(121);

        assertRefused(longName, null, 999.0, TOGETHER);
        assertRefused(longName, 999.0, null, TOGETHER);
        assertRefused(" ", 999.0, 999.0, TOGETHER);
        assertRefused(longName, 999.0, 999.0, TOO_LONG);
        assertRefused("A", 999.0, 999.0, OUT_OF_RANGE);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "\t", "\n", "\r\n  ", "\u0000", "\u001f"})
    @DisplayName("white space and control characters alone are no name")
    void trimmedAwayNamesAreAbsent(String name) {
        assertThat(DrivePoint.parse(name, null, null)).isNull();
        assertRefused(name, 54.0, -2.0, TOGETHER);
    }

    @ParameterizedTest
    @ValueSource(strings = {"\u00a0", "\u2003", "\u3000", "\ufeff"})
    @DisplayName("a no-break space, wide space or byte-order mark is kept as a name, as trim() leaves it")
    void unicodeSpacesAreNames(String name) {
        assertThat(DrivePoint.parse(name, 54.0, -2.0)).isEqualTo(new DrivePoint(name, 54.0, -2.0));
        assertRefused(name, null, null, TOGETHER);
    }

    @Test
    @DisplayName("the length is measured after trimming, in UTF-16 units")
    void lengthIsOfTheTrimmedName() {
        String exact = "y".repeat(120);

        assertThat(DrivePoint.parse("  " + exact + "\n", 54.0, -2.0).name()).isEqualTo(exact);
        assertThat(DrivePoint.parse("\uD83C\uDF04".repeat(60), 54.0, -2.0)).isNotNull();
        assertRefused("\uD83C\uDF04".repeat(60) + "a", 54.0, -2.0, TOO_LONG);
    }

    static Stream<Arguments> accepted() {
        return Stream.of(Arguments.of(90.0, 180.0), Arguments.of(-90.0, -180.0), Arguments.of(0.0, 0.0),
                Arguments.of(-0.0, -0.0), Arguments.of(Math.nextDown(90.0), Math.nextUp(-180.0)),
                Arguments.of(Double.MIN_VALUE, -Double.MIN_VALUE));
    }

    @ParameterizedTest
    @MethodSource("accepted")
    @DisplayName("both edges of both ranges are inside, and the figures are kept to the bit")
    void edgesAreAccepted(double lat, double lon) {
        DrivePoint point = DrivePoint.parse("A", lat, lon);

        assertThat(Double.doubleToRawLongBits(point.lat())).isEqualTo(Double.doubleToRawLongBits(lat));
        assertThat(Double.doubleToRawLongBits(point.lon())).isEqualTo(Double.doubleToRawLongBits(lon));
    }

    static Stream<Arguments> outside() {
        return Stream.of(Arguments.of(Math.nextUp(90.0), 0.0), Arguments.of(Math.nextDown(-90.0), 0.0),
                Arguments.of(0.0, Math.nextUp(180.0)), Arguments.of(0.0, Math.nextDown(-180.0)),
                Arguments.of(Double.NaN, 0.0), Arguments.of(0.0, Double.NaN),
                Arguments.of(Double.POSITIVE_INFINITY, 0.0), Arguments.of(Double.NEGATIVE_INFINITY, 0.0),
                Arguments.of(0.0, Double.POSITIVE_INFINITY), Arguments.of(0.0, Double.NEGATIVE_INFINITY),
                Arguments.of(-2.0, 544.0), Arguments.of(100.0, 54.0));
    }

    @ParameterizedTest
    @MethodSource("outside")
    @DisplayName("a step past any edge, or a number that is not finite, is out of range")
    void outsideIsRefused(double lat, double lon) {
        assertRefused("A", lat, lon, OUT_OF_RANGE);
    }
}
