package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class LocationTideFactTest {

    private static final Set<String> IDENTITY = Set.of("locationId", "locationName");

    @Test
    @DisplayName("drift guard: every component but the identity pair has a same-named TideInfo accessor")
    void everyTideComponentMapsToATideInfoAccessor() {
        for (RecordComponent c : LocationTideFact.class.getRecordComponents()) {
            if (IDENTITY.contains(c.getName())) {
                continue;
            }
            Method onTideInfo = null;
            for (RecordComponent t : BriefingSlot.TideInfo.class.getRecordComponents()) {
                if (t.getName().equals(c.getName())) {
                    onTideInfo = t.getAccessor();
                }
            }
            assertThat(onTideInfo).as("TideInfo accessor for " + c.getName()).isNotNull();
            assertThat(boxed(onTideInfo.getReturnType())).as("type of " + c.getName())
                    .isEqualTo(boxed(c.getType()));
        }
    }

    @Test
    @DisplayName("the identity pair mirrors the slot's own components")
    void identityMirrorsTheSlot() {
        for (String name : IDENTITY) {
            boolean found = false;
            for (RecordComponent s : BriefingSlot.class.getRecordComponents()) {
                found |= s.getName().equals(name);
            }
            assertThat(found).as("BriefingSlot component " + name).isTrue();
        }
    }

    @Test
    @DisplayName("from() returns null for null, a null tide, and a null tide state")
    void fromReturnsNullWithoutTideState() {
        assertThat(LocationTideFact.from(null)).isNull();
        assertThat(LocationTideFact.from(
                new BriefingSlot(1L, "Durham", null, Verdict.GO, null, null, java.util.List.of()))).isNull();
        assertThat(LocationTideFact.from(
                new BriefingSlot(1L, "Durham", null, Verdict.GO, null, BriefingSlot.TideInfo.NONE,
                        java.util.List.of()))).isNull();
    }

    @Test
    @DisplayName("from() copies tideMatch and forLite() removes it")
    void fromCopiesTideMatchAndForLiteRemovesIt() {
        BriefingSlot.TideInfo tide = new BriefingSlot.TideInfo("LOW", false, null, null, false, false, null,
                null, null, null, null, null, null, null, null, null, null, null, null, 52);
        LocationTideFact fact = LocationTideFact.from(new BriefingSlot(7L, "Bamburgh", null, Verdict.GO, null,
                tide, java.util.List.of()));

        assertThat(fact.tideMatch()).isEqualTo(52);
        assertThat(fact.forLite().tideMatch()).isNull();
    }

    @Test
    @DisplayName("from() copies tideGood and forLite() removes it")
    void fromCopiesTideGoodAndForLiteRemovesIt() {
        BriefingSlot.TideInfo tide = new BriefingSlot.TideInfo("MID", false, null, null, false, false, null,
                null, null, null, null, null, null, null, null, null, null, null, null, 80, true);
        LocationTideFact fact = LocationTideFact.from(new BriefingSlot(7L, "Bamburgh", null, Verdict.GO, null,
                tide, java.util.List.of()));

        assertThat(fact.tideGood()).isTrue();
        assertThat(fact.goodOrAligned()).isTrue();
        assertThat(fact.forLite().tideGood()).isNull();
    }

    @Test
    @DisplayName("JSON cached before tideGood existed reads back, and goodOrAligned falls back to tideAligned")
    void oldJsonFallsBackToTideAligned() throws Exception {
        com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper()
                .registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule());

        LocationTideFact fact = mapper.readValue(
                "{\"locationName\":\"Bamburgh\",\"tideState\":\"HIGH\",\"tideAligned\":true}",
                LocationTideFact.class);
        BriefingSlot.TideInfo info = mapper.readValue("{\"tideState\":\"HIGH\",\"tideAligned\":false}",
                BriefingSlot.TideInfo.class);

        assertThat(fact.tideGood()).isNull();
        assertThat(fact.goodOrAligned()).isTrue();
        assertThat(info.tideGood()).isNull();
        assertThat(info.goodOrAligned()).isFalse();
    }

    private static Class<?> boxed(Class<?> type) {
        if (type == boolean.class) {
            return Boolean.class;
        }
        return type;
    }
}
