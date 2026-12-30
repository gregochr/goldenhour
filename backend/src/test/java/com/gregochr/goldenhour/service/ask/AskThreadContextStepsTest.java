package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.ThreadExchange.PickRef;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static com.gregochr.goldenhour.service.ask.AskFixtures.GENERATED_AT;
import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.TONIGHT;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.astroNight;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.auroraNight;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.nightsOnly;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Pins, one branch at a time, the steps {@link AskThreadContext} cuts a pick line into: the solar tail
 * (verdict, drive, tide clause) and the night kind-specific figures (clear-sky line, aurora facts).
 */
class AskThreadContextStepsTest {

    private static final String SUNSET = "2026-10-05_sunset";
    private static final String ASTRO = "2026-10-05_astro";
    private static final String AURORA = "2026-10-05_aurora";
    private static final AskUserContext PRO = new AskUserContext(7L, UserRole.PRO_USER, true);

    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);

    private List<String> lines(AskSnapshot snapshot, String windowId) {
        AskTools tools = new AskTools(snapshot, PRO, AskScope.ALL, driveTimes, new ObjectMapper());
        AskThreadContext context = AskThreadContext.of(
                new AskThread(List.of(new ThreadExchange("q", "s", List.of(new PickRef(1L, windowId)), List.of(),
                        GENERATED_AT, false))),
                snapshot, AskScope.ALL, tools, null, false, true);
        return context.exchanges().getFirst().pickLines();
    }

    private List<String> solarLines(String tideState, boolean tideAligned) {
        BriefingRegion coast = AskFixtures.region("Coast", true,
                AskFixtures.coastal(1L, "Whitby", 4, tideState, tideAligned));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, coast)), List.of()));
        return lines(snapshot, SUNSET);
    }

    private static AskSnapshot.NightSpot spot(Integer bortle, String cloud, String auroraSummary, String alert,
            Double kp) {
        return new AskSnapshot.NightSpot(1L, "Whitby", "Coast", 54.9, -1.6, false, bortle, 21.4, 5, "summary", cloud,
                "visible", "moon", "NEW", 1.0, 4, auroraSummary, false, null, alert, kp);
    }

    @Test
    @DisplayName("a solar pick whose tide is aligned ends with the tide suits clause, whatever the state band")
    void solarTideAlignedSaysTideSuits() {
        assertThat(solarLines("HIGH", true)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + SUNSET + " · Today sunset at 19:00 · rated 4 · "
                        + "WORTH_IT · tide suits");
    }

    @Test
    @DisplayName("a solar pick whose tide is not aligned names the lower-cased state band and that it is not wanted")
    void solarTideNotAlignedNamesTheState() {
        assertThat(solarLines("LOW", false)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + SUNSET + " · Today sunset at 19:00 · rated 4 · "
                        + "WORTH_IT · tide low, not the water it wants");
    }

    @Test
    @DisplayName("a solar pick with no tide state and no alignment has no tide clause")
    void solarNoTideNoClause() {
        assertThat(solarLines(null, false)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + SUNSET + " · Today sunset at 19:00 · rated 4 · "
                        + "WORTH_IT");
    }

    @Test
    @DisplayName("a solar pick carries the asker's drive minutes between the verdict and the tide clause")
    void solarDriveComesBeforeTide() {
        when(driveTimes.getAllMinutes(7L)).thenReturn(Map.of(1L, 55));

        assertThat(solarLines("LOW", false)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + SUNSET + " · Today sunset at 19:00 · rated 4 · "
                        + "WORTH_IT · 55 min from home · tide low, not the water it wants");
    }

    @Test
    @DisplayName("an astro pick with a clear-sky line shows it after the Bortle class and before the drive")
    void astroCloudLineFollowsBortle() {
        when(driveTimes.getAllMinutes(7L)).thenReturn(Map.of(1L, 30));
        AskSnapshot snapshot = nightsOnly(null, astroNight(TONIGHT, spot(2, "Clear skies", null, null, null)));

        assertThat(lines(snapshot, ASTRO)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + ASTRO
                        + " · tonight astro · rated 5 · Bortle 2 · Clear skies · 30 min from home");
    }

    @Test
    @DisplayName("an astro clear-sky line longer than the cap is cut to it")
    void astroCloudLineIsCapped() {
        String longLine = "c".repeat(AskTools.CLEAR_SKY_CAP + 25);
        AskSnapshot snapshot = nightsOnly(null, astroNight(TONIGHT, spot(null, longLine, null, null, null)));

        assertThat(lines(snapshot, ASTRO)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + ASTRO + " · tonight astro · rated 5 · "
                        + AskTools.cap(longLine, AskTools.CLEAR_SKY_CAP));
        assertThat(lines(snapshot, ASTRO).getFirst()).doesNotContain(longLine);
    }

    @Test
    @DisplayName("an aurora pick never shows the clear-sky line even when the spot carries one")
    void auroraPickIgnoresCloudLine() {
        AskSnapshot snapshot = nightsOnly(null, auroraNight(TONIGHT, spot(null, "Clear skies", null, null, null)));

        assertThat(lines(snapshot, AURORA)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + AURORA + " · tonight aurora · rated 4");
    }

    @Test
    @DisplayName("an aurora pick with only an alert level shows just the lower-cased alert")
    void auroraAlertOnly() {
        AskSnapshot snapshot = nightsOnly(null, auroraNight(TONIGHT, spot(null, null, null, "SEVERE", null)));

        assertThat(lines(snapshot, AURORA)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + AURORA + " · tonight aurora · rated 4 · alert severe");
    }

    @Test
    @DisplayName("an aurora pick with only a Kp shows it to one decimal, rounding half up")
    void auroraKpOnly() {
        AskSnapshot snapshot = nightsOnly(null, auroraNight(TONIGHT, spot(null, null, null, null, 5.25)));

        assertThat(lines(snapshot, AURORA)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + AURORA + " · tonight aurora · rated 4 · max Kp 5.3");
    }

    @Test
    @DisplayName("an aurora pick with only a summary shows it capped, and all three come in alert, Kp, summary order")
    void auroraSummaryOnlyAndFullOrder() {
        String longSummary = "s".repeat(AskTools.NIGHT_SUMMARY_CAP + 40);
        AskSnapshot summaryOnly = nightsOnly(null, auroraNight(TONIGHT, spot(null, null, longSummary, null, null)));
        AskSnapshot everything = nightsOnly(null, auroraNight(TONIGHT, spot(4, null, "Bright", "MODERATE", 6.0)));

        assertThat(lines(summaryOnly, AURORA)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + AURORA + " · tonight aurora · rated 4 · "
                        + AskTools.cap(longSummary, AskTools.NIGHT_SUMMARY_CAP));
        assertThat(lines(everything, AURORA)).containsExactly(
                "1. Whitby (Coast) · locationId 1 · windowId " + AURORA
                        + " · tonight aurora · rated 4 · Bortle 4 · alert moderate · max Kp 6.0 · Bright");
    }
}
