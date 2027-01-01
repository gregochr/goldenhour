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
            assertThat(LowCloudBlend.viaConeTable(percent)).as("cone %d", percent)
                    .isEqualTo(choice.get("table_cone").get(percent).intValue());
            assertThat(LowCloudBlend.viaFarTable(percent)).as("far %d", percent)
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
            assertThat(LowCloudBlend.viaConeTable(raw)).isEqualTo(vector.get("cone").intValue());
            assertThat(LowCloudBlend.viaFarTable(blend(vector.get("farMembers"))))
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
        "55.0, 1.5999, true",
        "55.0, 1.6, false",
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
}
