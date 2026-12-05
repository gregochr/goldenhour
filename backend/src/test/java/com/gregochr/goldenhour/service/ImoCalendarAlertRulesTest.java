package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ImoCalendarFetchEntity;
import com.gregochr.goldenhour.entity.ImoCalendarFetchOutcome;
import com.gregochr.goldenhour.repository.ImoCalendarFetchRepository;
import com.gregochr.goldenhour.service.ImoCalendarAlertRules.Alert;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * {@link ImoCalendarAlertRules} over a mocked refresh log: one case per rule branch, with the exact subject and body
 * of every alert.
 */
class ImoCalendarAlertRulesTest {

    private static final String URL = "https://www.imo.net/files/meteor-shower/cal2027.pdf";
    private static final EnumSet<ImoCalendarFetchOutcome> PARSED = EnumSet.of(
            ImoCalendarFetchOutcome.INVALID, ImoCalendarFetchOutcome.STORED, ImoCalendarFetchOutcome.UNCHANGED);

    private ImoCalendarFetchRepository fetchLog;
    private ImoCalendarAlertRules rules;

    @BeforeEach
    void setUp() {
        fetchLog = mock(ImoCalendarFetchRepository.class);
        rules = new ImoCalendarAlertRules(fetchLog);
    }

    private static ImoCalendarFetchEntity row(ImoCalendarFetchOutcome outcome, String sha) {
        ImoCalendarFetchEntity row = new ImoCalendarFetchEntity();
        row.setOutcome(outcome);
        row.setSha256(sha);
        return row;
    }

    private static ImoCalendarFetchEntity failedRow() {
        return row(ImoCalendarFetchOutcome.FAILED, null);
    }

    // ---- failureAlert --------------------------------------------------------------------------------------

    @Test
    @DisplayName("failureAlert: three FAILED rows newest-first is the third consecutive failure and says so")
    void failureAlertOnExactlyThreeFailedInARow() {
        when(fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(2027))
                .thenReturn(List.of(failedRow(), failedRow(), failedRow(), row(ImoCalendarFetchOutcome.STORED, "a")));

        Optional<Alert> alert = rules.failureAlert(2027, URL, "boom");

        assertThat(alert).contains(new Alert(
                "PhotoCast: the IMO 2027 meteor calendar has failed to load three runs in a row",
                "The weekly meteor calendar refresh could not fetch " + URL + " on three runs in a row "
                        + "(Run Now counts as a run). Latest: boom\n\nThe stored peak table is unchanged and the "
                        + "app keeps using it. The usual cause is a moved URL (photocast.meteor.imo.base-url) or "
                        + "the host not being reachable from production.\n"));
    }

    @Test
    @DisplayName("failureAlert: an empty history, one and two failures send nothing")
    void failureAlertIsSilentBeforeTheThirdFailure() {
        when(fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(2026)).thenReturn(List.of());
        when(fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(2027)).thenReturn(List.of(failedRow()));
        when(fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(2028))
                .thenReturn(List.of(failedRow(), failedRow()));

        assertThat(rules.failureAlert(2026, URL, "d")).isEmpty();
        assertThat(rules.failureAlert(2027, URL, "d")).isEmpty();
        assertThat(rules.failureAlert(2028, URL, "d")).isEmpty();
    }

    @Test
    @DisplayName("failureAlert: a fourth consecutive failure does not repeat the alert")
    void failureAlertDoesNotRepeatOnTheFourth() {
        when(fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(2027))
                .thenReturn(List.of(failedRow(), failedRow(), failedRow(), failedRow()));

        assertThat(rules.failureAlert(2027, URL, "d")).isEmpty();
    }

    @Test
    @DisplayName("failureAlert: a success between failures resets the count")
    void failureAlertCountStopsAtANonFailedRow() {
        when(fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(2027)).thenReturn(
                List.of(failedRow(), failedRow(), row(ImoCalendarFetchOutcome.UNCHANGED, "a"), failedRow()));

        assertThat(rules.failureAlert(2027, URL, "d")).isEmpty();
    }

    @Test
    @DisplayName("failureAlert: an unreadable history is swallowed and sends nothing")
    void failureAlertSwallowsAHistoryReadFailure() {
        when(fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(2027))
                .thenThrow(new IllegalStateException("db down"));

        assertThat(rules.failureAlert(2027, URL, "d")).isEmpty();
    }

    // ---- invalidAlert --------------------------------------------------------------------------------------

    @Test
    @DisplayName("invalidAlert: the first parsed run for the year alerts, with every problem listed")
    void invalidAlertWithNoPreviousParsedRun() {
        when(fetchLog.findFirstByCalendarYearAndOutcomeInOrderByAttemptedAtDescIdDesc(2027, PARSED))
                .thenReturn(Optional.empty());

        Optional<Alert> alert = rules.invalidAlert(2027, URL, "sha-a", List.of("p1", "p2"));

        assertThat(alert).contains(new Alert("PhotoCast: the IMO 2027 meteor calendar could not be read",
                "The IMO 2027 calendar at " + URL + " was fetched but did not parse and validate, so nothing was "
                        + "written and the stored 2027 rows are unchanged.\n\nProblems:\n- p1\n- p2\n\n"
                        + "This usually means IMO changed the layout of Table 5 or its prose. The parser is "
                        + "ImoCalendarParser.\n"));
    }

    @Test
    @DisplayName("invalidAlert: the same bad PDF as the previous INVALID run is not alerted twice")
    void invalidAlertIsOncePerDistinctPdf() {
        when(fetchLog.findFirstByCalendarYearAndOutcomeInOrderByAttemptedAtDescIdDesc(2027, PARSED))
                .thenReturn(Optional.of(row(ImoCalendarFetchOutcome.INVALID, "sha-a")));

        assertThat(rules.invalidAlert(2027, URL, "sha-a", List.of("p1"))).isEmpty();
    }

    @Test
    @DisplayName("invalidAlert: a different bad PDF than the previous INVALID run alerts again")
    void invalidAlertForADifferentPdf() {
        when(fetchLog.findFirstByCalendarYearAndOutcomeInOrderByAttemptedAtDescIdDesc(2027, PARSED))
                .thenReturn(Optional.of(row(ImoCalendarFetchOutcome.INVALID, "sha-a")));

        assertThat(rules.invalidAlert(2027, URL, "sha-b", List.of("p1"))).isPresent();
    }

    @Test
    @DisplayName("invalidAlert: a previous STORED run with the same hash does not suppress the alert")
    void invalidAlertAfterAStoredRunWithTheSameHash() {
        when(fetchLog.findFirstByCalendarYearAndOutcomeInOrderByAttemptedAtDescIdDesc(2027, PARSED))
                .thenReturn(Optional.of(row(ImoCalendarFetchOutcome.STORED, "sha-a")));

        assertThat(rules.invalidAlert(2027, URL, "sha-a", List.of("p1"))).isPresent();
    }

    @Test
    @DisplayName("invalidAlert: an unreadable history alerts rather than staying silent")
    void invalidAlertWhenTheHistoryCannotBeRead() {
        when(fetchLog.findFirstByCalendarYearAndOutcomeInOrderByAttemptedAtDescIdDesc(2027, PARSED))
                .thenThrow(new IllegalStateException("db down"));

        assertThat(rules.invalidAlert(2027, URL, "sha-a", List.of("p1"))).isPresent();
    }

    // ---- notPublishedAlert ---------------------------------------------------------------------------------

    @Test
    @DisplayName("notPublishedAlert: on 30 September nothing is asked of the log and nothing is sent")
    void notPublishedAlertIsSilentOnThe30thOfSeptember() {
        assertThat(rules.notPublishedAlert(2027, URL, LocalDate.of(2026, 9, 30))).isEmpty();

        verifyNoInteractions(fetchLog);
    }

    @Test
    @DisplayName("notPublishedAlert: on 1 October with no NOT_PUBLISHED row since the 1st it alerts, once-only text")
    void notPublishedAlertOnThe1stOfOctober() {
        when(fetchLog.existsByCalendarYearAndOutcomeAndAttemptedAtGreaterThanEqual(2027,
                ImoCalendarFetchOutcome.NOT_PUBLISHED, Instant.parse("2026-09-30T23:00:00Z"))).thenReturn(false);

        Optional<Alert> alert = rules.notPublishedAlert(2027, URL, LocalDate.of(2026, 10, 1));

        assertThat(alert).contains(new Alert("PhotoCast: the IMO 2027 meteor calendar is not published yet",
                "It is 2026-10-01 and " + URL + " still answers 404. IMO normally publishes next year's calendar "
                        + "by the autumn. Until it does, 2027 meteor peaks use the code's fixed dates and rates. "
                        + "This alert is sent once.\n"));
    }

    @Test
    @DisplayName("notPublishedAlert: a NOT_PUBLISHED row already logged since 1 October means it was sent")
    void notPublishedAlertIsOnceOnly() {
        when(fetchLog.existsByCalendarYearAndOutcomeAndAttemptedAtGreaterThanEqual(2027,
                ImoCalendarFetchOutcome.NOT_PUBLISHED, Instant.parse("2026-09-30T23:00:00Z"))).thenReturn(true);

        assertThat(rules.notPublishedAlert(2027, URL, LocalDate.of(2026, 12, 31))).isEmpty();
    }

    @Test
    @DisplayName("notPublishedAlert: the window opens on 1 October of the current year, so 1 January is silent")
    void notPublishedAlertIsSilentInJanuary() {
        assertThat(rules.notPublishedAlert(2028, URL, LocalDate.of(2027, 1, 1))).isEmpty();

        verifyNoInteractions(fetchLog);
    }

    @Test
    @DisplayName("notPublishedAlert: an unreadable history is swallowed and sends nothing")
    void notPublishedAlertSwallowsAHistoryReadFailure() {
        when(fetchLog.existsByCalendarYearAndOutcomeAndAttemptedAtGreaterThanEqual(2027,
                ImoCalendarFetchOutcome.NOT_PUBLISHED, Instant.parse("2026-09-30T23:00:00Z")))
                .thenThrow(new IllegalStateException("db down"));

        assertThat(rules.notPublishedAlert(2027, URL, LocalDate.of(2026, 11, 5))).isEmpty();
    }

    // ---- revisionAlert -------------------------------------------------------------------------------------

    @Test
    @DisplayName("revisionAlert: names the year and lists each before-and-after line")
    void revisionAlertListsEveryRevision() {
        Alert alert = ImoCalendarAlertRules.revisionAlert(2026, URL, List.of("GEM: a", "PER: b"));

        assertThat(alert).isEqualTo(new Alert("PhotoCast: IMO revised its 2026 meteor calendar",
                "The IMO 2026 calendar at " + URL + " now differs from the peaks stored for 2026 (IMO revised it). "
                        + "The new values are already stored.\n\nBefore -> after:\n- GEM: a\n- PER: b\n"));
    }
}
