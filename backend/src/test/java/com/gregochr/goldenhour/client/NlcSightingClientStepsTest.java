package com.gregochr.goldenhour.client;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import com.gregochr.goldenhour.config.NlcProperties;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.model.NlcSightingReport;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.util.NlcTestSeason;
import com.gregochr.goldenhour.util.RestClientMocks;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

/**
 * Exact-value tests for the named steps {@link NlcSightingClient#refresh()} and its table-row parse are built from:
 * the scheduler-fire outcome each branch reports and the pure row helpers.
 */
class NlcSightingClientStepsTest {

    private static final Clock FIXED_AUGUST = Clock.fixed(Instant.parse("2026-08-12T10:00:00Z"), ZoneOffset.UTC);

    private static final String ROW_A = row("Ann", "Elgin", "Scotland", "26", "08", "11", "23:30");
    private static final String ROW_B = row("Bob", "Dundee", "Scotland", "26", "08", "10", "23:10");

    private static String row(String observer, String location, String country, String yy, String mm, String dd,
            String ut) {
        return "<tr><td title=\"Observer\">" + observer + "</td><td title=\"Location\">" + location
                + "</td><td title=\"Country\">" + country + "</td><td title=\"yy\">20" + yy
                + "</td><td title=\"mm\">" + mm + "</td><td title=\"dd\">" + dd
                + "</td><td title=\"UT-Start\">" + ut + "</td></tr>";
    }

    private static String page(String... rows) {
        return "<html><body><table>" + String.join("", rows) + "</table></body></html>";
    }

    private static NlcSightingClient client(RestClient rest, boolean inSeason) {
        return new NlcSightingClient(rest, new NlcProperties(), NlcTestSeason.withSeason(inSeason), FIXED_AUGUST);
    }

    private static HttpClientErrorException notFound() {
        return HttpClientErrorException.create(HttpStatus.NOT_FOUND, "Not Found", HttpHeaders.EMPTY, new byte[0], null);
    }

    private static SchedulerFireOutcome.Report refreshReport(NlcSightingClient c, List<NlcSightingReport>[] out) {
        return SchedulerFireOutcome.capture(() -> out[0] = c.refresh());
    }

    @SuppressWarnings("unchecked")
    private static List<NlcSightingReport>[] holder() {
        return new List[1];
    }

    // ── refresh outcomes ─────────────────────────────────────────────────────

    @Test
    @DisplayName("outside the season a month-page URL reports SKIPPED 'Outside the NLC season' and never fetches")
    void refresh_outsideSeasonMonthPage_reportsSkipped() {
        RestClient rest = mock(RestClient.class);
        List<NlcSightingReport>[] out = holder();

        SchedulerFireOutcome.Report report = refreshReport(client(rest, false), out);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Outside the NLC season");
        assertThat(out[0]).isEmpty();
        verify(rest, never()).get();
    }

    @Test
    @DisplayName("one parsed row reports SUCCEEDED with the singular '1 sighting report parsed'")
    void refresh_oneReport_reportsSingularSummary() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGet(rest, String.class, page(ROW_A));
        List<NlcSightingReport>[] out = holder();

        SchedulerFireOutcome.Report report = refreshReport(client(rest, true), out);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("1 sighting report parsed");
        assertThat(out[0]).containsExactly(
                new NlcSightingReport("Ann", "Elgin, Scotland", Instant.parse("2026-08-11T23:30:00Z")));
    }

    @Test
    @DisplayName("two parsed rows report the plural '2 sighting reports parsed', newest first")
    void refresh_twoReports_reportsPluralSummaryNewestFirst() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGet(rest, String.class, page(ROW_B, ROW_A));
        List<NlcSightingReport>[] out = holder();

        SchedulerFireOutcome.Report report = refreshReport(client(rest, true), out);

        assertThat(report.summary()).isEqualTo("2 sighting reports parsed");
        assertThat(out[0]).extracting(NlcSightingReport::observer).containsExactly("Ann", "Bob");
    }

    @Test
    @DisplayName("an empty page reports SUCCEEDED with '0 sighting reports parsed' and caches the empty list")
    void refresh_emptyPage_reportsZeroPlural() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGet(rest, String.class, "");
        List<NlcSightingReport>[] out = holder();

        SchedulerFireOutcome.Report report = refreshReport(client(rest, true), out);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("0 sighting reports parsed");
        assertThat(out[0]).isEmpty();
    }

    @Test
    @DisplayName("a first-ever 404 reports FAILED 'NLCNET page not found' and returns no reports")
    void refresh_notFoundWithNoCache_reportsFailedAndEmpty() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGetThrows(rest, String.class, notFound());
        List<NlcSightingReport>[] out = holder();

        SchedulerFireOutcome.Report report = refreshReport(client(rest, true), out);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("NLCNET page not found — not retrying until tomorrow");
        assertThat(out[0]).isEmpty();
    }

    @Test
    @DisplayName("a second refresh the same day after a 404 reports 'not found earlier today' and does not fetch")
    void refresh_sameDayAfterNotFound_reportsEarlierTodayWithoutFetching() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGetThrows(rest, String.class, notFound());
        NlcSightingClient c = client(rest, true);
        c.refresh();
        List<NlcSightingReport>[] out = holder();

        SchedulerFireOutcome.Report report = refreshReport(c, out);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary())
                .isEqualTo("NLCNET page not found earlier today — not retrying until tomorrow");
        assertThat(out[0]).isEmpty();
        verify(rest, times(1)).get();
    }

    @Test
    @DisplayName("a 404 on a different URL the same day does not suppress the fetch of the new URL")
    void refresh_notFoundThenDifferentUrl_fetchesAgain() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGetThrows(rest, String.class, notFound());
        NlcProperties props = new NlcProperties();
        NlcSightingClient c = new NlcSightingClient(rest, props, NlcTestSeason.inSeason(), FIXED_AUGUST);
        c.refresh();
        props.setSightingsUrl("https://example.invalid/other");

        c.refresh();

        verify(rest, times(2)).get();
    }

    @Test
    @DisplayName("a 404 on the same URL is retried once the UK date has moved on")
    void refresh_notFoundThenNextDay_fetchesAgain() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGetThrows(rest, String.class, notFound());
        Instant[] now = {Instant.parse("2026-08-12T10:00:00Z")};
        Clock movingClock = new Clock() {
            @Override
            public java.time.ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(java.time.ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return now[0];
            }
        };
        NlcSightingClient c = new NlcSightingClient(rest, new NlcProperties(), NlcTestSeason.inSeason(), movingClock);
        c.refresh();
        now[0] = Instant.parse("2026-08-13T10:00:00Z");

        c.refresh();

        verify(rest, times(2)).get();
    }

    @Test
    @DisplayName("a generic failure reports FAILED with the exception message and returns no reports")
    void refresh_genericFailure_reportsMessage() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGetThrows(rest, String.class, new RuntimeException("boom"));
        List<NlcSightingReport>[] out = holder();

        SchedulerFireOutcome.Report report = refreshReport(client(rest, true), out);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("NLCNET scrape failed: boom");
        assertThat(out[0]).isEmpty();
    }

    @Test
    @DisplayName("a generic failure with no message reports 'NLCNET scrape failed: null'")
    void refresh_genericFailureWithoutMessage_reportsNull() {
        RestClient rest = mock(RestClient.class);
        RestClientMocks.stubGetThrows(rest, String.class, new RuntimeException());

        SchedulerFireOutcome.Report report = refreshReport(client(rest, true), holder());

        assertThat(report.summary()).isEqualTo("NLCNET scrape failed: null");
    }

    // ── usesMonthPlaceholders ────────────────────────────────────────────────

    @Test
    @DisplayName("usesMonthPlaceholders is false for null and for a URL with no placeholder")
    void usesMonthPlaceholders_nullAndPlain_false() {
        assertThat(NlcSightingClient.usesMonthPlaceholders(null)).isFalse();
        assertThat(NlcSightingClient.usesMonthPlaceholders("https://ed-co.net/nlcnet/")).isFalse();
    }

    @Test
    @DisplayName("usesMonthPlaceholders is true for {year} alone, {month} alone and both")
    void usesMonthPlaceholders_eachPlaceholder_true() {
        assertThat(NlcSightingClient.usesMonthPlaceholders("https://x/{year}")).isTrue();
        assertThat(NlcSightingClient.usesMonthPlaceholders("https://x/{month}")).isTrue();
        assertThat(NlcSightingClient.usesMonthPlaceholders("https://x/{year}-{month}")).isTrue();
    }

    // ── hasRequiredCells ─────────────────────────────────────────────────────

    @Test
    @DisplayName("hasRequiredCells is true when location is non-empty and the four date cells are present")
    void hasRequiredCells_allPresent_true() {
        assertThat(NlcSightingClient.hasRequiredCells("Elgin", "2026", "08", "11", "23:30")).isTrue();
        assertThat(NlcSightingClient.hasRequiredCells("Elgin", "", "", "", "")).isTrue();
    }

    @Test
    @DisplayName("hasRequiredCells is false for a null or empty location")
    void hasRequiredCells_badLocation_false() {
        assertThat(NlcSightingClient.hasRequiredCells(null, "2026", "08", "11", "23:30")).isFalse();
        assertThat(NlcSightingClient.hasRequiredCells("", "2026", "08", "11", "23:30")).isFalse();
    }

    @Test
    @DisplayName("hasRequiredCells is false when any one of year, month, day or start time is null")
    void hasRequiredCells_eachNullCell_false() {
        assertThat(NlcSightingClient.hasRequiredCells("E", null, "08", "11", "23:30")).isFalse();
        assertThat(NlcSightingClient.hasRequiredCells("E", "2026", null, "11", "23:30")).isFalse();
        assertThat(NlcSightingClient.hasRequiredCells("E", "2026", "08", null, "23:30")).isFalse();
        assertThat(NlcSightingClient.hasRequiredCells("E", "2026", "08", "11", null)).isFalse();
    }

    // ── tableInstant ─────────────────────────────────────────────────────────

    @Test
    @DisplayName("tableInstant keeps an evening time on the reported day")
    void tableInstant_eveningTime_sameDay() {
        assertThat(NlcSightingClient.tableInstant("2026", "08", "11", "23:30"))
                .isEqualTo(Instant.parse("2026-08-11T23:30:00Z"));
    }

    @Test
    @DisplayName("tableInstant moves a small-hours colon-less time to the following day")
    void tableInstant_smallHoursColonless_nextDay() {
        assertThat(NlcSightingClient.tableInstant("2026", "08", "11", "0017"))
                .isEqualTo(Instant.parse("2026-08-12T00:17:00Z"));
    }

    @Test
    @DisplayName("tableInstant takes the first day of a range and rolls a small-hours month end into the next month")
    void tableInstant_dayRangeAtMonthEnd_firstDayThenNextMonth() {
        assertThat(NlcSightingClient.tableInstant("2026", "07", "31-01", "01:15"))
                .isEqualTo(Instant.parse("2026-08-01T01:15:00Z"));
    }

    @Test
    @DisplayName("tableInstant is null for a non-numeric year, month, day or time")
    void tableInstant_unparseableCell_null() {
        assertThat(NlcSightingClient.tableInstant("abcd", "08", "11", "23:30")).isNull();
        assertThat(NlcSightingClient.tableInstant("2026", "ag", "11", "23:30")).isNull();
        assertThat(NlcSightingClient.tableInstant("2026", "08", "xx", "23:30")).isNull();
        assertThat(NlcSightingClient.tableInstant("2026", "08", "11", "late")).isNull();
    }

    @Test
    @DisplayName("tableInstant is null for an overflowing digit run and for an out-of-range date or time")
    void tableInstant_outOfRange_null() {
        assertThat(NlcSightingClient.tableInstant("99999999999", "08", "11", "23:30")).isNull();
        assertThat(NlcSightingClient.tableInstant("2026", "13", "11", "23:30")).isNull();
        assertThat(NlcSightingClient.tableInstant("2026", "02", "30", "23:30")).isNull();
        assertThat(NlcSightingClient.tableInstant("2026", "08", "11", "25:30")).isNull();
    }

    // ── fullLocation ─────────────────────────────────────────────────────────

    @Test
    @DisplayName("fullLocation appends ', country' only when the country is non-empty")
    void fullLocation_countryBranches() {
        assertThat(NlcSightingClient.fullLocation("Elgin", "Scotland")).isEqualTo("Elgin, Scotland");
        assertThat(NlcSightingClient.fullLocation("Elgin", "")).isEqualTo("Elgin");
        assertThat(NlcSightingClient.fullLocation("Elgin", null)).isEqualTo("Elgin");
    }
}
