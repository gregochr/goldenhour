package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDateTime;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link LowCloudBlend}: its numbers against the Python study that fitted them, and the
 * edges of the mask.
 */
class LowCloudBlendTest {

    private static final Path CHOICE = Path.of("..", "scripts", "low-cloud-blend", "data-cone", "choice.json");

    private static JsonNode vectors() throws IOException {
        try (InputStream in = LowCloudBlendTest.class.getResourceAsStream("/low-cloud-blend/vectors.json")) {
            return new ObjectMapper().readTree(in);
        }
    }

    private static Integer at(JsonNode members, int i) {
        return members.get(i).intValue();
    }

    private static int blend(JsonNode members) {
        return LowCloudBlend.blendPoint(at(members, 0), at(members, 1), at(members, 2), at(members, 3));
    }

    @Test
    @DisplayName("both tables equal the frozen tables of choice.json, which is the file that was reviewed")
    void tablesEqualChoiceJson() throws IOException, NoSuchAlgorithmException {
        byte[] bytes = Files.readAllBytes(CHOICE);
        assertThat(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)))
                .isEqualTo("e4be93a9b20f828c273b6514a8d94b89ea397acfd4a2078aa42783c4ab8d8ba2");
        JsonNode choice = new ObjectMapper().readTree(bytes);

        assertThat(choice.get("table_cone")).hasSize(101);
        assertThat(choice.get("table_far")).hasSize(101);
        for (int percent = 0; percent <= 100; percent++) {
            assertThat(LowCloudBlend.Tables.ONE_DAY.cone(percent)).as("cone %d", percent)
                    .isEqualTo(choice.get("table_cone").get(percent).intValue());
            assertThat(LowCloudBlend.Tables.ONE_DAY.far(percent)).as("far %d", percent)
                    .isEqualTo(choice.get("table_far").get(percent).intValue());
        }
    }

    @Test
    @DisplayName("the point blend, cone mean and tables give what the Python gives for every vector")
    void matchesPythonVectors() throws IOException {
        JsonNode vectors = vectors();
        assertThat(vectors.get("points").size()).isEqualTo(60);
        assertThat(vectors.get("cones").size()).isEqualTo(80);

        for (JsonNode point : vectors.get("points")) {
            assertThat(blend(point.get("members"))).as("%s", point).isEqualTo(point.get("blend").intValue());
        }
        for (JsonNode vector : vectors.get("cones")) {
            JsonNode points = vector.get("points");
            int raw = LowCloudBlend.coneMean(blend(points.get(0)), blend(points.get(1)), blend(points.get(2)));
            assertThat(raw).as("%s", vector).isEqualTo(vector.get("coneBlend").intValue());
            assertThat(LowCloudBlend.Tables.ONE_DAY.cone(raw)).isEqualTo(vector.get("cone").intValue());
            assertThat(LowCloudBlend.Tables.ONE_DAY.far(blend(vector.get("farMembers"))))
                    .isEqualTo(vector.get("far").intValue());
        }
    }

    @ParameterizedTest
    @CsvSource({"0,0,0,1,0", "0,0,1,1,1", "0,1,1,1,1", "100,100,100,99,100", "3,3,3,3,3"})
    @DisplayName("a point rounds half up")
    void pointRoundsHalfUp(int a, int b, int c, int d, int expected) {
        assertThat(LowCloudBlend.blendPoint(a, b, c, d)).isEqualTo(expected);
    }

    @Test
    @DisplayName("the cone mean rounds down")
    void coneRoundsDown() {
        assertThat(LowCloudBlend.coneMean(60, 61, 61)).isEqualTo(60);
    }

    @Test
    @DisplayName("any one missing model leaves the point with no blend")
    void missingMemberHasNoBlend() {
        assertThat(LowCloudBlend.blendPoint(null, 1, 2, 3)).isNull();
        assertThat(LowCloudBlend.blendPoint(1, null, 2, 3)).isNull();
        assertThat(LowCloudBlend.blendPoint(1, 2, null, 3)).isNull();
        assertThat(LowCloudBlend.blendPoint(1, 2, 3, null)).isNull();
    }

    @ParameterizedTest
    @CsvSource({
        "49.999, -5.0, false",
        "50.0, -5.0, true",
        "54.5, 1.5999, true",
        "54.5, 1.6, false",
        "60.0, 2.0, false",
        "50.0, -0.3001, true",
        "50.0, -0.3, false",
        "50.5, 0.699, true",
        "50.5, 0.701, false",
        "50.999, 1.5999, true",
        "51.0, 1.5999, true"
    })
    @DisplayName("the mask: south of 50, east of 1.6, and the corner south of 51")
    void mask(double lat, double lon, boolean blendable) {
        assertThat(LowCloudBlend.hasBlend(lat, lon)).isEqualTo(blendable);
    }

    @ParameterizedTest
    @CsvSource({
        "54.89, 1.5, true",
        "54.9, 0.949, true",
        "54.9, 0.95, false",
        "55.5, 0.69, true",
        "55.5, 0.70, false",
        "57.0, 0.06, true",
        "57.0, 0.07, false"
    })
    @DisplayName("from 54.9N the mask follows the slanted edge of the Met Office area")
    void northernEdge(double lat, double lon, boolean blendable) {
        assertThat(LowCloudBlend.hasBlend(lat, lon)).isEqualTo(blendable);
        assertThat(LowCloudBlend.inEasternArea(lat, lon)).isEqualTo(!blendable);
        assertThat(LowCloudBlend.hasFarBlend(lat, lon)).isTrue();
    }

    @ParameterizedTest
    @CsvSource({
        "51.0, 1.59, false",
        "51.0, 1.60, true",
        "51.0, 2.5, true",
        "50.99, 1.60, false",
        "57.0, 3.0, true",
        "55.0, -1.5, false"
    })
    @DisplayName("the eastern area starts at 1.6E and 51N")
    void easternArea(double lat, double lon, boolean eastern) {
        assertThat(LowCloudBlend.inEasternArea(lat, lon)).isEqualTo(eastern);
    }

    @ParameterizedTest
    @CsvSource({
        "51.0, 1.60, true",
        "50.99, 1.60, false",
        "55.0, -1.5, true",
        "49.9, -5.0, false",
        "49.9, 2.0, false",
        "50.5, 0.701, false"
    })
    @DisplayName("the far point is also open in the eastern area")
    void farMask(double lat, double lon, boolean blendable) {
        assertThat(LowCloudBlend.hasFarBlend(lat, lon)).isEqualTo(blendable);
    }

    @ParameterizedTest
    @CsvSource({"2, TWO_DAYS", "3, THREE_DAYS"})
    @DisplayName("each further day's tables equal the frozen tables of the two data-twoday files")
    void furtherTablesEqualJson(int daysAhead, LowCloudBlend.Tables tables)
            throws IOException, NoSuchAlgorithmException {
        JsonNode cone = frozen("choice.json", "b398278a11f86cecb50a909334c3f3a0c1674847aa89dae74f8486031865d39e");
        JsonNode far = frozen("far-choice.json",
                "49fcc9b4a149d311f58657cb9f700f974b3a6a50a608eb8571bf8f062f1a9398");
        JsonNode coneTable = cone.get("leads").get(String.valueOf(daysAhead)).get("table_blend");
        JsonNode farTable = far.get("leads").get(String.valueOf(daysAhead)).get("table_blend");

        assertThat(LowCloudBlend.Tables.forDaysAhead(daysAhead)).isEqualTo(tables);
        assertThat(coneTable).hasSize(101);
        assertThat(farTable).hasSize(101);
        for (int percent = 0; percent <= 100; percent++) {
            assertThat(tables.cone(percent)).as("cone %d", percent).isEqualTo(coneTable.get(percent).intValue());
            assertThat(tables.far(percent)).as("far %d", percent).isEqualTo(farTable.get(percent).intValue());
        }
    }

    private static JsonNode frozen(String file, String sha256) throws IOException, NoSuchAlgorithmException {
        byte[] bytes = Files.readAllBytes(Path.of("..", "scripts", "low-cloud-blend", "data-twoday", file));
        assertThat(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)))
                .isEqualTo(sha256);
        return new ObjectMapper().readTree(bytes);
    }

    @Test
    @DisplayName("today and tomorrow use the one-day tables, and beyond three days there are none")
    void tablesByDay() {
        assertThat(LowCloudBlend.Tables.forDaysAhead(-1)).isEqualTo(LowCloudBlend.Tables.ONE_DAY);
        assertThat(LowCloudBlend.Tables.forDaysAhead(0)).isEqualTo(LowCloudBlend.Tables.ONE_DAY);
        assertThat(LowCloudBlend.Tables.forDaysAhead(1)).isEqualTo(LowCloudBlend.Tables.ONE_DAY);
        assertThat(LowCloudBlend.Tables.forDaysAhead(4)).isNull();
    }

    @Test
    @DisplayName("the further-ahead vectors: cone and far at leads 1, 2 and 3, including a missing model")
    void matchesFurtherVectors() throws IOException {
        JsonNode vectors;
        try (InputStream in = getClass().getResourceAsStream("/low-cloud-blend/further-vectors.json")) {
            vectors = new ObjectMapper().readTree(in);
        }
        assertThat(vectors.get("cone").size()).isEqualTo(18);
        assertThat(vectors.get("far").size()).isEqualTo(24);

        for (JsonNode vector : vectors.get("cone")) {
            Integer[] means = new Integer[3];
            for (int i = 0; i < means.length; i++) {
                means[i] = nullableBlend(vector.get("points").get(i));
                assertThat(means[i]).as("%s", vector).isEqualTo(nullable(vector.get("point_means").get(i)));
            }
            Integer raw = means[0] == null || means[1] == null || means[2] == null
                    ? null : LowCloudBlend.coneMean(means[0], means[1], means[2]);
            assertThat(raw).as("%s", vector).isEqualTo(nullable(vector.get("raw")));
            Integer mapped = raw == null ? null
                    : LowCloudBlend.Tables.forDaysAhead(vector.get("lead").intValue()).cone(raw);
            assertThat(mapped).as("%s", vector).isEqualTo(nullable(vector.get("mapped")));
        }
        for (JsonNode vector : vectors.get("far")) {
            Integer raw = nullableBlend(vector.get("members"));
            assertThat(raw).as("%s", vector).isEqualTo(nullable(vector.get("raw")));
            Integer mapped = raw == null ? null
                    : LowCloudBlend.Tables.forDaysAhead(vector.get("lead").intValue()).far(raw);
            assertThat(mapped).as("%s", vector).isEqualTo(nullable(vector.get("mapped")));
        }
    }

    private static Integer nullable(JsonNode value) {
        return value.isNull() ? null : value.intValue();
    }

    private static Integer nullableBlend(JsonNode members) {
        return LowCloudBlend.blendPoint(nullable(members.get(0)), nullable(members.get(1)),
                nullable(members.get(2)), nullable(members.get(3)));
    }

    @ParameterizedTest
    @CsvSource({"0, 0, true", "1, -600, true", "2, 3059, false", "2, 3060, true", "2, 3061, true",
        "3, 3059, false", "3, 3060, true"})
    @DisplayName("two and three days ahead the event hour must be at least 51 hours away")
    void modelRange(int daysAhead, long minutesAhead, boolean covered) {
        LocalDateTime eventHour = LocalDateTime.of(2030, 1, 15, 16, 0);

        assertThat(LowCloudBlend.modelCovers(daysAhead, eventHour.minusMinutes(minutesAhead), eventHour))
                .isEqualTo(covered);
    }
}
