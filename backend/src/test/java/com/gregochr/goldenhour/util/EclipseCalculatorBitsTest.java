package com.gregochr.goldenhour.util;

import com.gregochr.goldenhour.model.EclipseCircumstances;
import com.gregochr.goldenhour.service.EclipseCatalog;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@link EclipseCalculator#circumstances} pinned to the raw bits of every figure it returns, for every catalogued
 * eclipse over places that see all of it, part of it (cut by sunrise or sunset) and none of it.
 */
class EclipseCalculatorBitsTest {

    /** {@code name, latitude, longitude} (east positive). */
    private record Place(String name, double latitude, double longitude) {
    }

    private static final List<Place> PLACES = List.of(
            new Place("London", 51.5074, -0.1278),
            new Place("Lerwick", 60.155, -1.145),
            new Place("Penzance", 50.1186, -5.5371),
            new Place("Keswick", 54.597, -3.1347),
            new Place("StornowayWest", 58.209, -6.3889),
            new Place("Reykjavik", 64.1466, -21.9426),
            new Place("Berlin", 52.52, 13.405),
            new Place("Moscow", 55.75, 37.62),
            new Place("Cairo", 30.04, 31.24),
            new Place("NewYork", 40.71, -74.0),
            new Place("Anchorage", 61.22, -149.9),
            new Place("Tokyo", 35.68, 139.69),
            new Place("Sydney", -33.87, 151.21),
            new Place("NorthPole", 90.0, 0.0),
            new Place("Longyearbyen", 78.22, 15.65),
            new Place("Null", 0.0, 0.0));

    static List<String> lines() {
        List<String> lines = new ArrayList<>();
        for (EclipseCatalog.Eclipse eclipse : EclipseCatalog.all()) {
            for (Place place : PLACES) {
                lines.add(eclipse.date() + " " + place.name() + " " + describe(EclipseCalculator.circumstances(
                        eclipse.elements(), place.latitude(), place.longitude())));
            }
        }
        return lines;
    }

    private static String describe(Optional<EclipseCircumstances> result) {
        return result.map(c -> String.join(" ", bits(c.magnitude()), bits(c.obscuration()),
                c.firstContactUtc().toString(), c.maximumUtc().toString(), c.lastContactUtc().toString(),
                bits(c.sunAltitudeDeg()), bits(c.sunAzimuthDeg()))).orElse("none");
    }

    private static String bits(double value) {
        return Long.toHexString(Double.doubleToRawLongBits(value));
    }

    @Test
    @DisplayName("every eclipse at every place returns the same bits and instants")
    void sameBits() throws IOException {
        assertThat(lines()).containsExactlyElementsOf(GoldenLines.read("eclipse-circumstances.txt"));
    }
}
