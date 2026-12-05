package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ImoCalendarFetchEntity;
import com.gregochr.goldenhour.entity.ImoCalendarFetchOutcome;
import com.gregochr.goldenhour.repository.ImoCalendarFetchRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.time.LocalDate;
import java.time.Month;
import java.time.ZoneOffset;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;

/**
 * The alert decisions of {@link ImoCalendarRefreshService}: which refresh outcomes deserve an admin email, and what it
 * says. Every rule reads {@code imo_calendar_fetch} (nothing is held in memory), and a history read that fails is
 * logged and never propagates, so a broken log table cannot stop the refresh. The service sends what these return
 * once the run's writes have committed.
 */
final class ImoCalendarAlertRules {

    private static final Logger LOG = LoggerFactory.getLogger(ImoCalendarRefreshService.class);

    private static final int FAILED_RUNS_BEFORE_ALERT = 3;

    /** From this month of the current year, an unpublished next-year calendar is worth one alert. */
    private static final Month NEXT_YEAR_EXPECTED_BY = Month.OCTOBER;

    private static final EnumSet<ImoCalendarFetchOutcome> PARSED_OUTCOMES = EnumSet.of(
            ImoCalendarFetchOutcome.INVALID, ImoCalendarFetchOutcome.STORED, ImoCalendarFetchOutcome.UNCHANGED);

    /** One email to send once the run's writes are done. */
    record Alert(String subject, String body) { }

    private final ImoCalendarFetchRepository fetchLog;

    /**
     * Constructs the rules over the refresh log.
     *
     * @param fetchLog the refresh log the alert rules read
     */
    ImoCalendarAlertRules(ImoCalendarFetchRepository fetchLog) {
        this.fetchLog = fetchLog;
    }

    /**
     * The alert for a third consecutive FAILED run, read from the log after this run's FAILED row was written.
     *
     * @param year   the calendar year that failed
     * @param url    the calendar URL
     * @param detail what went wrong this run
     * @return the alert when the year's latest runs are exactly three FAILED in a row, otherwise empty
     */
    Optional<Alert> failureAlert(int year, String url, String detail) {
        try {
            List<ImoCalendarFetchEntity> latest = fetchLog.findTop4ByCalendarYearOrderByAttemptedAtDescIdDesc(year);
            int run = 0;
            while (run < latest.size() && latest.get(run).getOutcome() == ImoCalendarFetchOutcome.FAILED) {
                run++;
            }
            if (run == FAILED_RUNS_BEFORE_ALERT) {
                return Optional.of(new Alert("PhotoCast: the IMO " + year + " meteor calendar has failed to load "
                        + "three runs in a row",
                        "The weekly meteor calendar refresh could not fetch " + url + " on three runs in a row "
                                + "(Run Now counts as a run). Latest: " + detail + "\n\nThe stored peak table is "
                                + "unchanged and the app keeps using it. The usual cause is a moved URL "
                                + "(photocast.meteor.imo.base-url) or the host not being reachable from "
                                + "production.\n"));
            }
        } catch (RuntimeException e) {
            LOG.warn("IMO calendar {}: could not read the failure history for the alert rule", year, e);
        }
        return Optional.empty();
    }

    /**
     * The alert for an INVALID parse, once per distinct PDF. Read before this run's INVALID row is written.
     *
     * @param year     the calendar year
     * @param url      the calendar URL
     * @param sha      the SHA-256 of this run's PDF
     * @param problems why the parse was rejected
     * @return the alert unless the previous parsed run was INVALID for this same PDF, otherwise empty; an unreadable
     *         history alerts
     */
    Optional<Alert> invalidAlert(int year, String url, String sha, List<String> problems) {
        boolean alert = true;
        try {
            alert = fetchLog.findFirstByCalendarYearAndOutcomeInOrderByAttemptedAtDescIdDesc(year, PARSED_OUTCOMES)
                    .map(prev -> !(prev.getOutcome() == ImoCalendarFetchOutcome.INVALID
                            && sha.equals(prev.getSha256())))
                    .orElse(true);
        } catch (RuntimeException e) {
            LOG.warn("IMO calendar {}: could not read the INVALID history, alerting", year, e);
        }
        if (!alert) {
            return Optional.empty();
        }
        return Optional.of(new Alert("PhotoCast: the IMO " + year + " meteor calendar could not be read",
                "The IMO " + year + " calendar at " + url + " was fetched but did not parse and validate, "
                        + "so nothing was written and the stored " + year + " rows are unchanged.\n\n"
                        + "Problems:\n- " + String.join("\n- ", problems) + "\n\nThis usually means IMO changed "
                        + "the layout of Table 5 or its prose. The parser is ImoCalendarParser.\n"));
    }

    /**
     * The once-only alert for next year's calendar still unpublished on or after 1 October. Read before this run's
     * NOT_PUBLISHED row is written.
     *
     * @param year  the unpublished calendar year
     * @param url   the calendar URL
     * @param today the UK civil date
     * @return the alert from 1 October when no NOT_PUBLISHED row exists since then, otherwise empty
     */
    Optional<Alert> notPublishedAlert(int year, String url, LocalDate today) {
        boolean alert = false;
        try {
            if (!today.isBefore(LocalDate.of(today.getYear(), NEXT_YEAR_EXPECTED_BY, 1))) {
                Instant since = ForecastHorizon.ukDayStartUtc(LocalDate.of(today.getYear(), NEXT_YEAR_EXPECTED_BY, 1))
                        .toInstant(ZoneOffset.UTC);
                alert = !fetchLog.existsByCalendarYearAndOutcomeAndAttemptedAtGreaterThanEqual(
                        year, ImoCalendarFetchOutcome.NOT_PUBLISHED, since);
            }
        } catch (RuntimeException e) {
            LOG.warn("IMO calendar {}: could not read the not-published history", year, e);
        }
        if (!alert) {
            return Optional.empty();
        }
        return Optional.of(new Alert("PhotoCast: the IMO " + year + " meteor calendar is not published yet",
                "It is " + today + " and " + url + " still answers 404. IMO normally publishes next year's "
                        + "calendar by the autumn. Until it does, " + year + " meteor peaks use the code's "
                        + "fixed dates and rates. This alert is sent once.\n"));
    }

    /**
     * The alert for a revision of an existing row's night or rate.
     *
     * @param year      the calendar year
     * @param url       the calendar URL
     * @param revisions one before-and-after line per revised shower
     * @return the alert
     */
    static Alert revisionAlert(int year, String url, List<String> revisions) {
        return new Alert("PhotoCast: IMO revised its " + year + " meteor calendar",
                "The IMO " + year + " calendar at " + url + " now differs from the peaks stored for " + year
                        + " (IMO revised it). The new values are already stored.\n\nBefore -> after:\n- "
                        + String.join("\n- ", revisions) + "\n");
    }
}
