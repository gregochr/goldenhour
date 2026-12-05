package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.ImoCalendarClient;
import com.gregochr.goldenhour.client.ImoCalendarException;
import com.gregochr.goldenhour.entity.ImoCalendarFetchEntity;
import com.gregochr.goldenhour.entity.ImoCalendarFetchOutcome;
import com.gregochr.goldenhour.entity.MeteorShowerPeakEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.repository.ImoCalendarFetchRepository;
import com.gregochr.goldenhour.repository.MeteorShowerPeakRepository;
import com.gregochr.goldenhour.service.ImoCalendarParser.ParsedPeak;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mockito;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The named steps of {@link ImoCalendarRefreshService}'s year attempt (404 split, parse step, upsert step,
 * store-and-reload step), driven through {@code refresh()} with exact expected values.
 */
class ImoCalendarRefreshStepsTest {

    private static final String URL_2026 = "https://www.imo.net/files/meteor-shower/cal2026.pdf";
    private static final String URL_2027 = "https://www.imo.net/files/meteor-shower/cal2027.pdf";
    private static final Instant NOW = Instant.parse("2026-09-15T10:00:00Z");
    private static final Instant EARLIER = Instant.parse("2026-06-01T00:00:00Z");
    private static final String OLD_SHA = "1".repeat(64);

    private static final List<String> MAJOR_ROWS = List.of(
            "Quadrantids (010 QUA) Dec 28–Jan 12 Jan 03 283 230 +49 41 2.1 80",
            "Lyrids (006 LYR) Apr 14–Apr 30 Apr 22 32 271 +34 49 2.9 18",
            "Perseids (007 PER) Jul 17–Aug 24 Aug 12 140 48 +58 59 2.2 100",
            "Orionids (008 ORI) Oct 02–Nov 07 Oct 20 208 95 +16 66 2.5 20",
            "Leonids (013 LEO) Nov 06–Nov 30 Nov 17 235 152 +22 71 2.5 15",
            "Geminids (004 GEM) Dec 04–Dec 20 Dec 14 262 112 +33 35 2.6 150");

    private ImoCalendarClient client;
    private MeteorShowerPeakRepository peaks;
    private ImoCalendarFetchRepository fetchLog;
    private MeteorPeakCalendar peakCalendar;
    private AdminAlertService alerts;
    private PlatformTransactionManager txManager;
    private TransactionStatus txStatus;

    @BeforeEach
    void setUp() {
        client = mock(ImoCalendarClient.class);
        peaks = mock(MeteorShowerPeakRepository.class);
        fetchLog = mock(ImoCalendarFetchRepository.class);
        peakCalendar = mock(MeteorPeakCalendar.class);
        alerts = mock(AdminAlertService.class);
        txManager = mock(PlatformTransactionManager.class);
        txStatus = mock(TransactionStatus.class);
        when(txManager.getTransaction(argThat((TransactionDefinition d) -> d != null
                && d.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRED)))
                .thenReturn(txStatus);
        when(txManager.getTransaction(argThat((TransactionDefinition d) -> d != null
                && d.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRES_NEW)))
                .thenReturn(mock(TransactionStatus.class));
        when(client.urlFor(2026)).thenReturn(URL_2026);
        when(client.urlFor(2027)).thenReturn(URL_2027);
        when(peaks.findAll()).thenReturn(List.of());
    }

    private ImoCalendarRefreshService service(Instant now) {
        return new ImoCalendarRefreshService(client, peaks, fetchLog, peakCalendar, alerts,
                Mockito.mock(DynamicSchedulerService.class), Clock.fixed(now, ZoneOffset.UTC), txManager);
    }

    private static byte[] pdf(List<String> rows) {
        try (PDDocument doc = new PDDocument()) {
            PDPage page = new PDPage();
            doc.addPage(page);
            try (PDPageContentStream content = new PDPageContentStream(doc, page)) {
                content.beginText();
                content.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 8);
                content.newLineAtOffset(20, 760);
                content.setLeading(12);
                for (String row : rows) {
                    content.showText(row);
                    content.newLine();
                }
                content.endText();
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static ImoCalendarClient.Fetched found(String url, byte[] bytes) {
        return new ImoCalendarClient.Fetched(url, 200, bytes);
    }

    private static ImoCalendarClient.Fetched notFound(String url) {
        return new ImoCalendarClient.Fetched(url, 404, null);
    }

    /** Stored 2026 rows equal to the parse of {@link #MAJOR_ROWS}, built from the parser as a fixture only. */
    private static List<MeteorShowerPeakEntity> storedMatching(byte[] bytes, String sha) {
        try {
            Map<String, ParsedPeak> parsed = ImoCalendarParser.parse(ImoCalendarPdfExtractor.extract(bytes), 2026);
            List<MeteorShowerPeakEntity> rows = new ArrayList<>();
            parsed.forEach((code, p) -> rows.add(new MeteorShowerPeakEntity(code, 2026, p.night(), p.maxUtc(),
                    p.zhr(), URL_2026, sha, EARLIER)));
            return rows;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static MeteorShowerPeakEntity byCode(List<MeteorShowerPeakEntity> rows, String code) {
        return rows.stream().filter(r -> r.getShowerCode().equals(code)).findFirst().orElseThrow();
    }

    private List<MeteorShowerPeakEntity> savedPeaks() {
        ArgumentCaptor<MeteorShowerPeakEntity> captor = ArgumentCaptor.forClass(MeteorShowerPeakEntity.class);
        verify(peaks, Mockito.atLeast(0)).save(captor.capture());
        return captor.getAllValues();
    }

    private List<ImoCalendarFetchEntity> savedLog() {
        ArgumentCaptor<ImoCalendarFetchEntity> captor = ArgumentCaptor.forClass(ImoCalendarFetchEntity.class);
        verify(fetchLog, Mockito.atLeast(0)).save(captor.capture());
        return captor.getAllValues();
    }

    private SchedulerFireOutcome.Report run() {
        return SchedulerFireOutcome.capture(service(NOW)::refresh);
    }

    // ---- the 404 step ---------------------------------------------------------------------------------------

    @Test
    @DisplayName("a 404 for this year is a FAILED row with status 404 and the moved-URL detail")
    void notFoundThisYearIsFailed() {
        when(client.fetch(2026)).thenReturn(notFound(URL_2026));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));

        SchedulerFireOutcome.Report report = run();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(report.summary()).isEqualTo("2026 failed · 2027 not published");
        List<ImoCalendarFetchEntity> log = savedLog();
        assertThat(log).extracting(ImoCalendarFetchEntity::getOutcome)
                .containsExactly(ImoCalendarFetchOutcome.FAILED, ImoCalendarFetchOutcome.NOT_PUBLISHED);
        assertThat(log.get(0).getHttpStatus()).isEqualTo(404);
        assertThat(log.get(0).getDetail())
                .isEqualTo(URL_2026 + " answered 404 for the current year (the URL may have moved)");
        assertThat(log.get(1).getHttpStatus()).isEqualTo(404);
        assertThat(log.get(1).getDetail()).isEqualTo("not published yet");
    }

    // ---- the upsert step ------------------------------------------------------------------------------------

    @Test
    @DisplayName("a shower with no stored row is inserted with the parsed night, ZHR, URL, hash and run time")
    void newShowerIsInsertedWithExactFields() {
        byte[] bytes = ImoCalendarFixtures.bytes("/imo/steps-calendar.pdf");
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        List<MeteorShowerPeakEntity> stored = storedMatching(bytes, OLD_SHA);
        stored.removeIf(r -> r.getShowerCode().equals("PER"));
        when(peaks.findAll()).thenReturn(stored);

        run();

        List<MeteorShowerPeakEntity> saved = savedPeaks();
        MeteorShowerPeakEntity inserted = byCode(saved, "PER");
        assertThat(inserted.getCalendarYear()).isEqualTo(2026);
        assertThat(inserted.getPeakNight()).isEqualTo(LocalDate.of(2026, 8, 11));
        assertThat(inserted.getZhr()).isEqualTo(100);
        assertThat(inserted.getSourceUrl()).isEqualTo(URL_2026);
        assertThat(inserted.getFetchedAt()).isEqualTo(NOW);
        assertThat(inserted.getSourceSha256())
                .isEqualTo("7e699c60dec31596b18633c4c7d772312e9951e778a25409eb7e46f990af72a5");
    }

    @Test
    @DisplayName("the upsert and the STORED log row run inside the transaction, and the reload only after commit")
    void storedPathOrdersTransactionWritesAndReload() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        List<MeteorShowerPeakEntity> stored = storedMatching(bytes, OLD_SHA);
        MeteorShowerPeakEntity leo = byCode(stored, "LEO");
        leo.setMaxUtc(Instant.parse("2026-11-17T23:45:00Z"));
        when(peaks.findAll()).thenReturn(stored);

        run();

        InOrder order = Mockito.inOrder(txManager, peaks, fetchLog, peakCalendar);
        order.verify(txManager).getTransaction(argThat((TransactionDefinition d) -> d != null
                && d.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRED));
        order.verify(peaks).findAll();
        order.verify(peaks).save(leo);
        order.verify(fetchLog).save(argThat((ImoCalendarFetchEntity r) ->
                r.getOutcome() == ImoCalendarFetchOutcome.STORED && r.getCalendarYear() == 2026));
        order.verify(txManager).commit(txStatus);
        order.verify(peakCalendar).reload();
    }

    @Test
    @DisplayName("a moved night writes the row and queues one revision line with the old and new night and ZHR")
    void movedNightIsRevisedAndAlerted() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        List<MeteorShowerPeakEntity> stored = storedMatching(bytes, OLD_SHA);
        MeteorShowerPeakEntity gem = byCode(stored, "GEM");
        gem.setPeakNight(LocalDate.of(2026, 12, 13));
        when(peaks.findAll()).thenReturn(stored);

        run();

        assertThat(gem.getPeakNight()).isEqualTo(LocalDate.of(2026, 12, 14));
        assertThat(gem.getFetchedAt()).isEqualTo(NOW);
        assertThat(gem.getSourceUrl()).isEqualTo(URL_2026);
        verify(alerts).sendMeteorCalendarAlert("PhotoCast: IMO revised its 2026 meteor calendar",
                "The IMO 2026 calendar at " + URL_2026 + " now differs from the peaks stored for 2026 "
                        + "(IMO revised it). The new values are already stored.\n\nBefore -> after:\n- "
                        + "GEM: night 2026-12-13 -> 2026-12-14, ZHR 150 -> 150\n");
    }

    @Test
    @DisplayName("a changed ZHR alone is a revision: the row is written and the line shows the rate change")
    void changedRateIsRevised() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        List<MeteorShowerPeakEntity> stored = storedMatching(bytes, OLD_SHA);
        byCode(stored, "LYR").setZhr(10);
        when(peaks.findAll()).thenReturn(stored);

        run();

        assertThat(byCode(stored, "LYR").getZhr()).isEqualTo(18);
        verify(alerts).sendMeteorCalendarAlert("PhotoCast: IMO revised its 2026 meteor calendar",
                "The IMO 2026 calendar at " + URL_2026 + " now differs from the peaks stored for 2026 "
                        + "(IMO revised it). The new values are already stored.\n\nBefore -> after:\n- "
                        + "LYR: night 2026-04-21 -> 2026-04-21, ZHR 10 -> 18\n");
    }

    @Test
    @DisplayName("a changed time of maximum alone rewrites the row but is not a revision and sends no email")
    void changedTimeIsWrittenWithoutARevision() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        List<MeteorShowerPeakEntity> stored = storedMatching(bytes, OLD_SHA);
        byCode(stored, "LEO").setMaxUtc(Instant.parse("2026-11-17T23:45:00Z"));
        when(peaks.findAll()).thenReturn(stored);

        SchedulerFireOutcome.Report report = run();

        assertThat(byCode(stored, "LEO").getMaxUtc()).isNull();
        assertThat(byCode(stored, "LEO").getFetchedAt()).isEqualTo(NOW);
        assertThat(report.summary()).isEqualTo("2026 stored · 2027 not published");
        verifyNoInteractions(alerts);
        verify(peakCalendar).reload();
    }

    @Test
    @DisplayName("an identical row under a new hash only has its hash filled: saved, not a write, outcome UNCHANGED")
    void hashOnlyFillIsNotAWrite() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        List<MeteorShowerPeakEntity> stored = storedMatching(bytes, null);
        when(peaks.findAll()).thenReturn(stored);

        SchedulerFireOutcome.Report report = run();

        assertThat(report.summary()).isEqualTo("2026 unchanged · 2027 not published");
        assertThat(savedPeaks()).hasSize(6);
        assertThat(savedPeaks()).allMatch(p -> p.getSourceSha256() != null && p.getFetchedAt().equals(EARLIER));
        assertThat(savedLog().get(0).getOutcome()).isEqualTo(ImoCalendarFetchOutcome.UNCHANGED);
        assertThat(savedLog().get(0).getDetail()).isEqualTo("no change");
        verify(peakCalendar, never()).reload();
    }

    @Test
    @DisplayName("an identical row under the same hash is not saved at all")
    void sameHashIsNotSaved() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        String sha = ImoCalendarRefreshStepsTest.shaOf(bytes);
        when(peaks.findAll()).thenReturn(storedMatching(bytes, sha));

        run();

        assertThat(savedPeaks()).isEmpty();
        assertThat(savedLog().get(0).getOutcome()).isEqualTo(ImoCalendarFetchOutcome.UNCHANGED);
    }

    @Test
    @DisplayName("rows stored for another year do not count as existing rows: the year is a first fill")
    void otherYearsRowsAreIgnored() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        MeteorShowerPeakEntity other = new MeteorShowerPeakEntity("GEM", 2025, LocalDate.of(2025, 12, 14), null, 150,
                "u", OLD_SHA, EARLIER);
        when(peaks.findAll()).thenReturn(List.of(other));

        SchedulerFireOutcome.Report report = run();

        assertThat(report.summary()).isEqualTo("2026 stored (first fill) · 2027 not published");
        assertThat(savedPeaks()).hasSize(6);
        assertThat(savedLog().get(0).getDetail()).isEqualTo("6 row(s) written");
    }

    // ---- parse and store steps ------------------------------------------------------------------------------

    @Test
    @DisplayName("an unparseable calendar is INVALID with the problems joined by semicolons and nothing is stored")
    void invalidParseWritesOnlyTheLogRow() {
        byte[] bytes = pdf(List.of("nothing useful here"));
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));

        SchedulerFireOutcome.Report report = run();

        assertThat(report.summary()).isEqualTo("2026 invalid · 2027 not published");
        assertThat(savedPeaks()).isEmpty();
        assertThat(savedLog()).extracting(ImoCalendarFetchEntity::getOutcome)
                .containsExactly(ImoCalendarFetchOutcome.INVALID, ImoCalendarFetchOutcome.NOT_PUBLISHED);
        assertThat(savedLog().get(0).getHttpStatus()).isEqualTo(200);
        verify(peakCalendar, never()).reload();
    }

    @Test
    @DisplayName("a store failure is a FAILED row with status 200 and the exception text, with no reload")
    void storeFailureIsFailed() {
        byte[] bytes = pdf(MAJOR_ROWS);
        when(client.fetch(2026)).thenReturn(found(URL_2026, bytes));
        when(client.fetch(2027)).thenReturn(notFound(URL_2027));
        when(peaks.findAll()).thenThrow(new IllegalStateException("db down"));

        SchedulerFireOutcome.Report report = run();

        assertThat(report.summary()).isEqualTo("2026 failed · 2027 not published");
        verify(peakCalendar, never()).reload();
        verify(fetchLog, times(2)).save(Mockito.argThat(r -> r.getOutcome() == ImoCalendarFetchOutcome.FAILED
                ? r.getHttpStatus() == 200 && r.getDetail()
                        .equals("the calendar was read but could not be stored: java.lang.IllegalStateException: "
                                + "db down")
                : r.getOutcome() == ImoCalendarFetchOutcome.NOT_PUBLISHED));
    }

    @Test
    @DisplayName("a client exception carries its HTTP status into the FAILED row; a runtime one has a null status")
    void fetchFailuresAreFailedRows() {
        when(client.fetch(2026)).thenThrow(new ImoCalendarException("HTTP 503", 503, null));
        when(client.fetch(2027)).thenThrow(new IllegalStateException("socket"));

        SchedulerFireOutcome.Report report = run();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        List<ImoCalendarFetchEntity> log = savedLog();
        assertThat(log.get(0).getHttpStatus()).isEqualTo(503);
        assertThat(log.get(0).getDetail()).isEqualTo("HTTP 503");
        assertThat(log.get(1).getHttpStatus()).isNull();
        assertThat(log.get(1).getDetail())
                .isEqualTo(URL_2027 + " could not be fetched: java.lang.IllegalStateException: socket");
    }

    private static String shaOf(byte[] bytes) {
        try {
            return java.util.HexFormat.of()
                    .formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
