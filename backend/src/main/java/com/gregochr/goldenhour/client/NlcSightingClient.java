package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.config.NlcProperties;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.model.NlcSightingReport;
import com.gregochr.goldenhour.service.NlcClarityService;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Scrapes noctilucent-cloud (NLC) observer reports from the NLCNET sightings page.
 *
 * <p>This is the realistic NLC data source: <strong>crowdsourced observer reports</strong>, not
 * a model. No public or paid API delivers a mesospheric (~80&nbsp;km) forecast, so PhotoCast can
 * only react to what someone actually saw. The page is fetched as static HTML and parsed with
 * Jsoup. Two NLCNET layouts are supported:
 *
 * <ul>
 *   <li>the <strong>live real-time season table</strong> (the current source), whose rows carry
 *       {@code <td title="Observer">}, {@code title="Location"}, {@code title="Country"},
 *       {@code title="yy|mm|dd"} and {@code title="UT-Start"} cells — selected by their
 *       {@code title} attribute so column reordering does not break the parse; and</li>
 *   <li>the older <strong>gallery caption</strong> format,
 *       {@code Alan C Tough from Elgin, Scotland on 2023, 06, 11-12 from 01:15 UT …}, kept as a
 *       cheap fallback so an archive URL still parses.</li>
 * </ul>
 *
 * <p>Because the live sightings live on a per-month page ({@code …/2026-july}), the configured URL
 * may contain {@code {year}} / {@code {month}} placeholders, resolved from the current date at
 * scrape time (see {@link #resolveUrl(LocalDate)}), so the scraper follows the season across
 * May–August without a config change.
 *
 * <p><strong>Best-effort and fail-open.</strong> Web scraping is inherently fragile — if the page
 * is unreachable, restructured, or a row does not match, that report (or the whole scrape) is
 * skipped and the previous cached list is retained. Callers therefore never see an exception; the
 * banner simply stays dark. Results are cached for {@link NlcProperties#getCacheTtlMinutes()} so
 * the scheduled scrape (not user requests) drives the fetch cadence.
 */
@Component
public class NlcSightingClient {

    private static final Logger LOG = LoggerFactory.getLogger(NlcSightingClient.class);

    /**
     * Matches an NLCNET sighting caption, capturing observer, location, date and start time.
     * Trailing content ("- HH:MM UT. NLC forms: …") is ignored. Tolerant of a single-day date
     * ({@code 06, 11}) or a night-spanning range ({@code 06, 11-12}) and of colon-less times
     * ({@code 0540}).
     */
    private static final Pattern CAPTION = Pattern.compile(
            "^(.+?)\\s+from\\s+(.+?)\\s+on\\s+(\\d{4}),\\s*(\\d{1,2}),\\s*(\\d{1,2})"
                    + "(?:\\s*-\\s*\\d{1,2})?\\s+from\\s+(\\d{1,2}):?(\\d{2})");

    /** Matches a UT time cell — {@code 00:17} or colon-less {@code 0017}. */
    private static final Pattern TIME = Pattern.compile("(\\d{1,2}):?(\\d{2})");

    /** Matches the first day number in a {@code dd} cell — {@code 01} or a range {@code 01-02}. */
    private static final Pattern FIRST_DAY = Pattern.compile("(\\d{1,2})");

    /** Hour-of-day below which a reported time is treated as the following morning. */
    private static final int MORNING_HOUR_CUTOFF = 12;

    /** UK local zone — the season page URL is resolved against the local date. */
    private static final ZoneId LONDON = ZoneId.of("Europe/London");

    /** Longest slice of an upstream error message written to the log (a 404 carries a whole HTML page). */
    private static final int MAX_LOGGED_ERROR_CHARS = 200;

    private final RestClient restClient;
    private final NlcProperties properties;
    private final NlcClarityService clarityService;
    private final Clock clock;

    private volatile CachedReports cache;

    /** URL that answered 404 and the UK date on which it did; not retried again that day. */
    private volatile NotFound notFound;

    /** UK date on which the out-of-season skip was last logged (one INFO line a day). */
    private volatile LocalDate lastSkipLogDate;

    /**
     * Constructs the client for production, on the real system clock.
     *
     * <p>Deliberately NOT the application's rewind-aware {@code Clock} bean: the scrape URL and the
     * shared cache are global, so a rewound admin request near a month boundary would otherwise
     * fetch the previous month's page and leave it in the cache, stamped fresh, for every reader.
     *
     * @param restClient shared outbound HTTP client
     * @param properties NLC configuration (sightings URL, cache TTL)
     * @param clarityService owner of the NLC season definition, shared with the hot topic
     */
    @Autowired
    public NlcSightingClient(RestClient restClient, NlcProperties properties,
            NlcClarityService clarityService) {
        this(restClient, properties, clarityService, Clock.system(LONDON));
    }

    /**
     * Constructs the client with an explicit clock (tests).
     *
     * @param restClient shared outbound HTTP client
     * @param properties NLC configuration (sightings URL, cache TTL)
     * @param clarityService owner of the NLC season definition, shared with the hot topic
     * @param clock source of the current UK date
     */
    public NlcSightingClient(RestClient restClient, NlcProperties properties,
            NlcClarityService clarityService, Clock clock) {
        this.restClient = restClient;
        this.properties = properties;
        this.clarityService = clarityService;
        this.clock = clock;
    }

    /**
     * Returns the parsed sighting reports, newest first, using the TTL cache.
     *
     * <p>On the first call (or once the cache is stale) the NLCNET page is fetched and parsed;
     * on any failure the previous cached list is returned, or an empty list if none exists yet.
     *
     * @return sighting reports ordered newest first; never null
     */
    public List<NlcSightingReport> getReports() {
        CachedReports current = cache;
        if (isFresh(current)) {
            return current.reports();
        }
        return refresh();
    }

    /**
     * Forces a re-scrape of the NLCNET page and refreshes the cache.
     *
     * <p>Called by the scheduled scrape job. Fails open: on error the previous cached list is
     * retained and returned.
     *
     * @return the freshly scraped reports, or the retained cache on failure; never null
     */
    public List<NlcSightingReport> refresh() {
        CachedReports current = cache;
        LocalDate today = LocalDate.now(clock.withZone(LONDON));
        if (usesMonthPlaceholders(properties.getSightingsUrl()) && !clarityService.isNlcSeason(today)) {
            return skipOutsideSeason(today);
        }
        String url = resolveUrl(today);
        if (answered404Today(url, today)) {
            LOG.debug("NLC sighting scrape skipped: {} answered 404 earlier today", url);
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED,
                    "NLCNET page not found earlier today — not retrying until tomorrow");
            return retained(current);
        }
        try {
            return scrape(url);
        } catch (HttpClientErrorException.NotFound e) {
            notFound = new NotFound(url, today);
            LOG.warn("NLC sighting page not found at {}; not retrying until tomorrow (retaining cached)", url);
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED,
                    "NLCNET page not found — not retrying until tomorrow");
            return retained(current);
        } catch (Exception e) {
            LOG.warn("NLC sighting scrape failed for {} (retaining cached): {}", url,
                    truncate(e.getMessage()));
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED,
                    "NLCNET scrape failed: " + truncate(e.getMessage()));
            return retained(current);
        }
    }

    /** True when the configured URL carries a {@code {year}} or {@code {month}} placeholder (null is false). */
    static boolean usesMonthPlaceholders(String configured) {
        return configured != null && (configured.contains("{year}") || configured.contains("{month}"));
    }

    /** Out-of-season skip: logs once per UK day, reports SKIPPED to the scheduler fire, returns no reports. */
    private List<NlcSightingReport> skipOutsideSeason(LocalDate today) {
        if (!today.equals(lastSkipLogDate)) {
            lastSkipLogDate = today;
            LOG.info("NLC sighting scrape skipped: outside the NLC season (the month pages only exist in it)");
        }
        SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Outside the NLC season");
        return List.of();
    }

    /** True when this exact URL already answered 404 on this UK date. */
    private boolean answered404Today(String url, LocalDate today) {
        NotFound missing = notFound;
        return missing != null && missing.date().equals(today) && missing.url().equals(url);
    }

    /** The reports of the cache entry read at the start of the refresh, or an empty list when there was none. */
    private static List<NlcSightingReport> retained(CachedReports current) {
        return current != null ? current.reports() : List.of();
    }

    /** Fetches and parses the page, refreshes the cache and reports SUCCEEDED; exceptions propagate to the caller. */
    private List<NlcSightingReport> scrape(String url) {
        String html = restClient.get()
                .uri(url)
                .retrieve()
                .body(String.class);
        List<NlcSightingReport> reports = parse(html);
        cache = new CachedReports(reports, ZonedDateTime.now(ZoneOffset.UTC));
        LOG.debug("NLC sighting scrape parsed {} report(s) from {}", reports.size(), url);
        SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                reports.size() + (reports.size() == 1 ? " sighting report" : " sighting reports") + " parsed");
        return reports;
    }

    /**
     * Resolves the configured sightings URL for a given date, substituting {@code {year}} and
     * {@code {month}} placeholders (the current-season page lives at {@code …/2026-july}). A URL
     * with no placeholders — e.g. a fixed archive page — is returned unchanged.
     *
     * <p>Package-private so the season-tracking substitution can be unit-tested without network.
     *
     * @param today the date whose year and month name drive the substitution
     * @return the resolved URL
     */
    String resolveUrl(LocalDate today) {
        String url = properties.getSightingsUrl();
        if (!usesMonthPlaceholders(url)) {
            return url;
        }
        String month = today.getMonth().getDisplayName(TextStyle.FULL, Locale.ENGLISH)
                .toLowerCase(Locale.ENGLISH);
        return url.replace("{year}", Integer.toString(today.getYear())).replace("{month}", month);
    }

    /**
     * Parses NLCNET sighting reports from a page's HTML, newest first.
     *
     * <p>Reads both supported layouts — the live real-time season {@code <table>} (rows keyed by
     * cell {@code title} attribute) and the older {@code div.caption} gallery format — so the same
     * client handles the current source and an archive fallback. Rows/captions that do not match
     * are skipped rather than throwing. Package-private so the parser can be unit-tested against
     * captured HTML without network.
     *
     * @param html the NLCNET page HTML
     * @return parsed reports ordered newest first; unmatched rows are skipped
     */
    List<NlcSightingReport> parse(String html) {
        if (html == null || html.isBlank()) {
            return List.of();
        }
        Document doc = Jsoup.parse(html);
        List<NlcSightingReport> reports = new ArrayList<>();
        for (Element row : doc.select("table tr")) {
            NlcSightingReport report = parseTableRow(row);
            if (report != null) {
                reports.add(report);
            }
        }
        for (Element caption : doc.select("div.caption")) {
            NlcSightingReport report = parseCaption(caption.text());
            if (report != null) {
                reports.add(report);
            }
        }
        reports.sort(Comparator.comparing(NlcSightingReport::reportedAt).reversed());
        return List.copyOf(reports);
    }

    /**
     * Parses a live-table row into a report, or null when the row is the header or is malformed.
     * Cells are located by their {@code title} attribute, so the header row (which uses {@code th})
     * and any incomplete row are skipped naturally.
     */
    private static NlcSightingReport parseTableRow(Element row) {
        String location = cellText(row, "Location");
        String yy = cellText(row, "yy");
        String mm = cellText(row, "mm");
        String dd = cellText(row, "dd");
        String utStart = cellText(row, "UT-Start");
        if (!hasRequiredCells(location, yy, mm, dd, utStart)) {
            return null;
        }
        Instant reportedAt = tableInstant(yy, mm, dd, utStart);
        if (reportedAt == null) {
            return null;
        }
        String observer = orEmpty(cellText(row, "Observer"));
        return new NlcSightingReport(observer, fullLocation(location, cellText(row, "Country")), reportedAt);
    }

    /** True when the location is non-empty and the year, month, day and start-time cells are all present. */
    static boolean hasRequiredCells(String location, String yy, String mm, String dd, String utStart) {
        return location != null && !location.isEmpty()
                && yy != null && mm != null && dd != null && utStart != null;
    }

    /** Turns the year, month, first-day and start-time cell texts into an instant, or null when any is unusable. */
    static Instant tableInstant(String yy, String mm, String dd, String utStart) {
        Integer year = parseIntOrNull(yy);
        Integer month = parseIntOrNull(mm);
        Integer day = firstMatch(FIRST_DAY, dd);
        int[] time = parseTime(utStart);
        if (year == null || month == null || day == null || time == null) {
            return null;
        }
        return toInstant(year, month, day, time[0], time[1]);
    }

    /** Appends the country to the location when the country cell is present and non-empty. */
    static String fullLocation(String location, String country) {
        return (country != null && !country.isEmpty()) ? location + ", " + country : location;
    }

    /** Returns the trimmed text of the {@code td} in {@code row} named by {@code title}, or null. */
    private static String cellText(Element row, String title) {
        Element cell = row.selectFirst("td[title=\"" + title + "\"]");
        return cell != null ? cell.text().trim() : null;
    }

    /**
     * Parses a {@code HH:MM} / {@code HHMM} time cell into {@code [hour, minute]}, or null when the
     * cell does not match or either component is not a usable number.
     */
    private static int[] parseTime(String text) {
        Matcher m = TIME.matcher(text);
        if (!m.find()) {
            return null;
        }
        Integer hour = parseIntOrNull(m.group(1));
        Integer minute = parseIntOrNull(m.group(2));
        return (hour != null && minute != null) ? new int[] {hour, minute} : null;
    }

    /**
     * Returns the first capture group of {@code pattern} in {@code text} as a number, or null when
     * the pattern does not match or the group is not a usable number.
     */
    private static Integer firstMatch(Pattern pattern, String text) {
        Matcher m = pattern.matcher(text);
        return m.find() ? parseIntOrNull(m.group(1)) : null;
    }

    /**
     * Parses {@code text} as an {@code int}, yielding null rather than throwing when it is not one.
     *
     * <p>Every numeric read in this scraper — cell text and regex capture group alike — goes through
     * here. The patterns above happen to bound each group to at most four digits today, but that is
     * an invariant of the regex, not of the page: relaxing one quantifier to tolerate a changed
     * upstream layout would otherwise let an overflowing digit run abort the whole scrape. Callers
     * treat null as "skip this row", which is what a best-effort scraper needs.
     *
     * @param text the raw text to parse; must not be null
     * @return the parsed value, or null when {@code text} is not a parseable {@code int}
     */
    private static Integer parseIntOrNull(String text) {
        try {
            return Integer.parseInt(text.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String orEmpty(String value) {
        return value != null ? value : "";
    }

    private static NlcSightingReport parseCaption(String text) {
        if (text == null) {
            return null;
        }
        Matcher m = CAPTION.matcher(text.trim());
        if (!m.find()) {
            return null;
        }
        String observer = m.group(1).trim();
        String location = m.group(2).trim();
        if (location.isEmpty()) {
            return null;
        }
        Integer year = parseIntOrNull(m.group(3));
        Integer month = parseIntOrNull(m.group(4));
        Integer day = parseIntOrNull(m.group(5));
        Integer hour = parseIntOrNull(m.group(6));
        Integer minute = parseIntOrNull(m.group(7));
        if (year == null || month == null || day == null || hour == null || minute == null) {
            return null;
        }
        Instant reportedAt = toInstant(year, month, day, hour, minute);
        if (reportedAt == null) {
            return null;
        }
        return new NlcSightingReport(observer, location, reportedAt);
    }

    /**
     * Builds the UTC instant of a sighting from its reported evening date and start time.
     *
     * <p>NLCNET logs the <em>evening</em> date; a small-hours time (before noon) therefore falls
     * on the following calendar day, so the day is advanced by one in that case. Returns null for
     * an out-of-range date/time (a malformed caption).
     */
    private static Instant toInstant(int year, int month, int day, int hour, int minute) {
        try {
            LocalDate date = LocalDate.of(year, month, day);
            if (hour < MORNING_HOUR_CUTOFF) {
                date = date.plusDays(1);
            }
            return date.atTime(hour, minute).toInstant(ZoneOffset.UTC);
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** Cuts an upstream error message to {@link #MAX_LOGGED_ERROR_CHARS} characters. */
    static String truncate(String message) {
        if (message == null || message.length() <= MAX_LOGGED_ERROR_CHARS) {
            return message;
        }
        return message.substring(0, MAX_LOGGED_ERROR_CHARS) + "... [truncated]";
    }

    private boolean isFresh(CachedReports cached) {
        return cached != null
                && ZonedDateTime.now(ZoneOffset.UTC)
                        .isBefore(cached.fetchedAt().plusMinutes(properties.getCacheTtlMinutes()));
    }

    /** A URL that answered 404, and the UK date it did so. */
    private record NotFound(String url, LocalDate date) {
    }

    /** Immutable cache entry pairing the parsed reports with their fetch time. */
    private record CachedReports(List<NlcSightingReport> reports, ZonedDateTime fetchedAt) {
    }
}
