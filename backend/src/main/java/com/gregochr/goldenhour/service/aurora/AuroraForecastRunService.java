package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastPreview;
import com.gregochr.goldenhour.model.AuroraForecastResultDto;
import com.gregochr.goldenhour.model.AuroraForecastRunRequest;
import com.gregochr.goldenhour.model.AuroraForecastRunResponse;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.solarutils.SolarCalculator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.TextStyle;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;

/**
 * Orchestrates manual aurora forecast runs for user-selected nights.
 *
 * <p>Unlike {@link AuroraOrchestrator} (which is driven by live NOAA alerts), this service
 * runs on demand from the Admin UI. It supports tonight, T+1, and T+2 by computing the
 * correct dark window for each requested date, fetching Kp forecasts, running weather triage
 * (for tonight only), calling Claude once per viable night, and storing results to the database.
 *
 * <p>Stored results persist across restarts and are independent of the live alert state machine.
 * They power the Aurora map mode for any date on the date strip — except a night run while
 * {@link AuroraStateCache#isSimulated()} was true, which is written with {@code simulated = true}
 * and never read back by {@link #getResultsForDate} or {@link #getAvailableDates}
 * (which also drops any real night whose best rating is below {@link #MIN_OFFERED_NIGHT_STARS}): the admin who
 * ran it already sees the outcome in this method's own synchronous response, and nobody else
 * should see fake-Kp scores presented as a real forecast.
 */
@Service
public class AuroraForecastRunService {

    private static final Logger LOG = LoggerFactory.getLogger(AuroraForecastRunService.class);

    /** True while a manual run is going; see {@link #runForecast}. */
    private final AtomicBoolean running = new AtomicBoolean();

    /** Durham, UK — representative UK reference latitude for twilight calculations. */
    static final double DURHAM_LAT = 54.776;

    /** Durham longitude. */
    static final double DURHAM_LON = -1.575;

    /** Buffer in minutes applied to civil twilight to approximate nautical twilight (−12°). */
    static final int NAUTICAL_BUFFER_MINUTES = 35;

    /** Number of nights shown in the preview (tonight, T+1, T+2). */
    private static final int PREVIEW_NIGHTS = 3;

    /**
     * The lowest best-of-night star rating that earns a night a map row. On the owner's scale 3 stars
     * is "only if close to home", the lowest rating still worth a trip; a night whose best location
     * is 1 or 2 stars is a quiet run and gives nobody a row.
     */
    static final int MIN_OFFERED_NIGHT_STARS = 3;

    /** Approximate cost per Claude call used for the estimated-cost display. */
    private static final double HAIKU_COST_USD = 0.01;

    private static final DateTimeFormatter TIME_FMT =
            DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.of("Europe/London"));

    private final NoaaSwpcClient noaaClient;
    private final WeatherTriageService weatherTriage;
    private final ClaudeAuroraInterpreter claudeInterpreter;
    private final LocationRepository locationRepository;
    private final AuroraForecastResultRepository resultRepository;
    private final AuroraProperties properties;
    private final SolarCalculator solarCalculator;
    private final AuroraStateCache stateCache;
    private final AuroraForecastResultWriter resultWriter;
    private final Clock clock;

    /**
     * Constructs the service with all required dependencies.
     *
     * @param noaaClient         NOAA SWPC client for Kp forecast data
     * @param weatherTriage      cloud cover triage service (used for tonight only)
     * @param claudeInterpreter  Claude aurora scoring service
     * @param locationRepository location data access
     * @param resultRepository   aurora result read access
     * @param properties         aurora configuration
     * @param solarCalculator    solar-utils twilight calculator
     * @param stateCache         aurora state machine (checked for simulation mode)
     * @param resultWriter       transactional per-night result writer
     * @param clock              supplies the instant {@link #currentNightDate()} compares against
     *                           dawn, and the start of the simulated Kp windows, which have to
     *                           overlap the nights that selection returns. ⚠️ Not a general "single
     *                           reference clock": the persisted result timestamp and the synthetic
     *                           space-weather reading times still read the system clock, since
     *                           neither is compared against a night
     */
    public AuroraForecastRunService(NoaaSwpcClient noaaClient,
            WeatherTriageService weatherTriage,
            ClaudeAuroraInterpreter claudeInterpreter,
            LocationRepository locationRepository,
            AuroraForecastResultRepository resultRepository,
            AuroraProperties properties,
            SolarCalculator solarCalculator,
            AuroraStateCache stateCache,
            AuroraForecastResultWriter resultWriter,
            Clock clock) {
        this.noaaClient = noaaClient;
        this.weatherTriage = weatherTriage;
        this.claudeInterpreter = claudeInterpreter;
        this.locationRepository = locationRepository;
        this.resultRepository = resultRepository;
        this.properties = properties;
        this.solarCalculator = solarCalculator;
        this.stateCache = stateCache;
        this.resultWriter = resultWriter;
        this.clock = clock;
    }

    /**
     * The date naming the dark window we are in — or the next one, if we are between dawn and dusk.
     *
     * <p><b>A night is not a day, and this is the whole reason this method exists.</b>
     * {@link #computeWindowForDate} runs a night from dusk on {@code D} to dawn on {@code D+1}, so
     * between midnight and dawn you are standing inside the window named <em>yesterday</em>. Keying
     * off the calendar date instead offered a window that had not started and labelled it
     * "Tonight" — up to seven hours a night in midwinter.
     *
     * <p>⚠️ <b>No calendar fixes that</b>, which is why this is an instant test rather than a
     * timezone choice. {@code Europe/London} would be worse in BST (its date rolls at UK midnight,
     * when the current night still has hours to run) and identical in GMT. The date
     * {@link #currentNight()} reads is scaffolding for the solar calculations; {@code now.isBefore(dawn)}
     * makes the actual decision, so the answer is the same on either calendar.
     *
     * <p>Deliberately the same rule, in the same shape, as
     * {@code AuroraPollingJob.calculateTonightWindow(now)} — which has always been right.
     *
     * <p>That agreement is pinned by {@code AuroraNightRuleAgreementTest}, which puts both on the
     * same instants through the real solar-utils calculator: every 97 minutes of a year, and a
     * second either side of every nautical dawn and dusk. It could not be written while the polling
     * job read the wall clock itself. It now takes its instant as an argument, so both answer for
     * the moment they are handed.
     *
     * <p>The rules are still declared twice: {@link #DURHAM_LAT}, {@link #DURHAM_LON} and
     * {@link #NAUTICAL_BUFFER_MINUTES} each have a twin in {@code AuroraPollingJob}. Change 35 to 30
     * in one and that test goes red. The latitude pair's two further copies, in
     * {@code ClaudeAuroraInterpreter} and {@code BriefingAuroraSummaryBuilder}, are outside it. If
     * you change the buffer, the zone or the comparison in one, change it in the other.
     *
     * <p><b>The map needs the same answer.</b> {@code GET /api/aurora/status} carries this date so
     * the frontend can default to the night in progress rather than to a calendar date of its own —
     * the client half of the same defect. It reads it through {@link #currentNight()}, which returns
     * the date with the instant the night ends; this method is that date alone, for the callers in
     * this class. Nothing outside this class may decide which night is current by any other means.
     *
     * @return the date whose dusk opened the current or next dark window
     */
    public LocalDate currentNightDate() {
        return currentNight().date();
    }

    /**
     * {@link #currentNightDate()}'s night, together with the instant it stops being the current one.
     *
     * <p>That instant is the nautical dawn closing the night's window — the same dawn
     * {@link #computeWindowForDate} gives it — and it is exactly when {@link #currentNightDate()}
     * starts naming the next night. Both halves come from one read of the clock, so they can never
     * straddle dawn and describe two different nights.
     *
     * <p><b>Carried on {@code GET /api/aurora/status} so the map can tell when a status it still
     * holds has stopped being true.</b> The frontend keeps the last status when a later fetch fails.
     * Without an end, a status taken before dawn went on naming yesterday's night as the one in
     * progress for the rest of the day.
     *
     * @return the current or next night, and the instant it ends
     */
    public CurrentNight currentNight() {
        ZoneId utc = ZoneId.of("UTC");
        LocalDateTime now = LocalDateTime.ofInstant(clock.instant(), utc);
        LocalDate today = now.toLocalDate();
        LocalDateTime nauticalDawnToday = nauticalDawn(today, utc);

        // Before dawn: the window that began at yesterday's dusk is still running, and this morning's
        // dawn ends it. From dawn on, tonight's window is the current one, and tomorrow's dawn ends it.
        return now.isBefore(nauticalDawnToday)
                ? new CurrentNight(today.minusDays(1), nauticalDawnToday.toInstant(ZoneOffset.UTC))
                : new CurrentNight(today, nauticalDawn(today.plusDays(1), utc).toInstant(ZoneOffset.UTC));
    }

    /**
     * The highest Kp NOAA forecasts for the rest of the night {@link #currentNight()} names — the
     * figure the poller itself reads tonight through, {@link AuroraOrchestrator#maxKpRestOfTonight},
     * handed this class's own window for that night and one read of the clock, so the viewline
     * endpoint and the state machine cannot disagree about what "tonight" or "the rest of it" is.
     *
     * @param forecast NOAA's Kp product: observed, estimated and predicted blocks alike
     * @return the highest Kp of the blocks still ahead in the current or next dark window, or 0 if none
     */
    public double maxKpRestOfCurrentNight(List<KpForecast> forecast) {
        ZonedDateTime now = ZonedDateTime.now(clock);
        TonightWindow window = computeWindowForDate(currentNight().date());
        return AuroraOrchestrator.maxKpRestOfTonight(forecast, window, now);
    }

    /**
     * Nautical dawn on {@code date} at the reference point, as {@link #computeWindowForDate} places
     * the end of the window named the day before.
     *
     * @param date the morning whose dawn to compute
     * @param utc  the zone the solar calculation answers in
     * @return that dawn, in UTC
     */
    private LocalDateTime nauticalDawn(LocalDate date, ZoneId utc) {
        return solarCalculator.civilDawn(DURHAM_LAT, DURHAM_LON, date, utc)
                .minusMinutes(NAUTICAL_BUFFER_MINUTES);
    }

    /**
     * Returns a 3-night Kp preview (tonight, T+1, T+2) for the night selector popup.
     *
     * <p>This is cheap to produce — it reads cached NOAA forecast data and queries the
     * locations table. No Claude API calls are made.
     *
     * <p>When simulation mode is active, the simulated Kp value is substituted for all
     * three nights so the night selector shows realistic data for an admin test run. The
     * simulation is read once, and its presence is the answer to "simulated?" — see
     * {@link AuroraStateCache#getSimulatedData()}.
     *
     * @return preview of the next three nights
     */
    public AuroraForecastPreview getPreview() {
        // One read of getSimulatedData(), not isSimulated() followed by a second, separate read of
        // getSimulatedData(): between the two, an admin's CLEAR/reset can null the data out from
        // under a flag that already read true, and .kp() below would NPE on the stale flag's say-so.
        AuroraStateCache.SimulatedNoaaData simData = stateCache.getSimulatedData();
        boolean isSimulated = simData != null;
        List<KpForecast> kpForecast;
        if (isSimulated) {
            kpForecast = AuroraSimulatedSpaceWeather.kpForecast(simData.kp(), clock);
        } else {
            kpForecast = noaaClient.fetchKpForecast();
        }

        int moderateThreshold = properties.getBortleThreshold().getModerate();
        int eligibleCount = locationRepository
                .findByBortleClassLessThanEqualAndEnabledTrue(moderateThreshold).size();

        // The night in progress, not today's date — see currentNightDate(). Before dawn these
        // differ, and offering "Tonight" for a window that starts at dusk is no use to someone
        // already standing under the one that is running.
        LocalDate currentNight = currentNightDate();
        List<AuroraForecastPreview.NightPreview> nights = new ArrayList<>();

        for (int i = 0; i < PREVIEW_NIGHTS; i++) {
            LocalDate date = currentNight.plusDays(i);
            TonightWindow window = computeWindowForDate(date);
            double maxKp = maxKpInWindow(kpForecast, window);
            AlertLevel level = AlertLevel.fromKp(maxKp);
            String gScale = gScaleFromKp(maxKp);
            boolean recommended = maxKp >= properties.getTriggers().getKpThreshold();
            String label = buildDateLabel(date, i);
            String summary = buildKpSummary(maxKp, kpForecast, window, level);
            nights.add(new AuroraForecastPreview.NightPreview(
                    date, label, maxKp, gScale, recommended, summary, eligibleCount));
        }

        return new AuroraForecastPreview(nights, isSimulated);
    }

    /**
     * Runs aurora forecasts for the user-selected nights, storing results to the database.
     *
     * <p>For each night:
     * <ol>
     *   <li>Computes the dark window (nautical dusk → nautical dawn).</li>
     *   <li>Finds the max Kp forecast for that window.</li>
     *   <li>Queries Bortle-eligible locations.</li>
     *   <li>Runs weather triage (tonight only; future dates use default cloud estimates).</li>
     *   <li>Calls Claude once for all viable locations.</li>
     *   <li>Persists all results (Claude-scored and triaged) keyed by date and location.</li>
     * </ol>
     *
     * <p>Each night's stored results are replaced atomically once that night's data is ready
     * (via {@link AuroraForecastResultWriter}), so re-running a night always produces fresh
     * data. The slow external calls (NOAA fetch, Claude) run outside any transaction — no
     * database connection is held across them — and a failure on a later night leaves earlier
     * nights' committed results intact.
     *
     * <p>One run at a time: every run is paid for, so a second request while one is going is refused before
     * anything is fetched or scored. The guard is this instance's own flag (the app runs as one instance), and the
     * scheduled aurora polling never takes or waits on it.
     *
     * @param request the nights to forecast
     * @return per-night outcomes and cost summary
     * @throws RunInProgressException if a run is already going (mapped to 409)
     */
    public AuroraForecastRunResponse runForecast(AuroraForecastRunRequest request) {
        List<LocalDate> nights = request.nights();
        if (nights == null || nights.isEmpty()) {
            return new AuroraForecastRunResponse(List.of(), 0, "~$0.00");
        }
        if (!running.compareAndSet(false, true)) {
            throw new RunInProgressException("An aurora forecast run is already in progress. Wait for it to finish.");
        }
        try {
            return runNights(nights);
        } finally {
            running.set(false);
        }
    }

    /**
     * The run itself, with the guard held.
     *
     * @param nights the requested nights, at least one
     * @return per-night outcomes and cost summary
     */
    private AuroraForecastRunResponse runNights(List<LocalDate> nights) {

        // One read of getSimulatedData(), not isSimulated() followed by a second, separate read of
        // getSimulatedData(): between the two, an admin's CLEAR/reset can null the data out from
        // under a flag that already read true, and buildSimulatedSpaceWeather would NPE on it.
        AuroraStateCache.SimulatedNoaaData simData = stateCache.getSimulatedData();
        boolean simulated = simData != null;
        SpaceWeatherData spaceWeather = simulated
                ? AuroraSimulatedSpaceWeather.spaceWeather(simData, clock)
                : noaaClient.fetchAll();
        List<KpForecast> kpForecast = spaceWeather.kpForecast();
        // Must be the same selection the preview offered, and for a second reason: it decides
        // which night gets *real* weather triage below.
        LocalDate currentNight = currentNightDate();
        RunContext run = new RunContext(spaceWeather, kpForecast, simulated, currentNight, Instant.now());

        List<AuroraForecastRunResponse.NightResult> results = new ArrayList<>();
        int totalClaudeCalls = 0;
        for (LocalDate date : nights) {
            NightOutcome outcome = runNight(date, run);
            results.add(outcome.result());
            totalClaudeCalls += outcome.claudeCalls();
        }

        String estimatedCost = String.format("~$%.2f", totalClaudeCalls * HAIKU_COST_USD);
        return new AuroraForecastRunResponse(results, totalClaudeCalls, estimatedCost);
    }

    /**
     * What one manual run reads once and shares across its nights.
     *
     * @param spaceWeather the NOAA (or simulated) reading handed to Claude
     * @param kpForecast   {@code spaceWeather}'s Kp forecast, read once
     * @param simulated    whether the run used simulated space weather
     * @param currentNight the night in progress or next up, which alone gets real weather triage
     * @param startedAt    the instant stamped on every row the run persists
     */
    private record RunContext(SpaceWeatherData spaceWeather, List<KpForecast> kpForecast,
            boolean simulated, LocalDate currentNight, Instant startedAt) {
    }

    /**
     * One night's outcome: its row in the response and how many Claude calls it made.
     *
     * @param result      the night's response row
     * @param claudeCalls Claude calls spent on the night (0 or 1)
     */
    private record NightOutcome(AuroraForecastRunResponse.NightResult result, int claudeCalls) {
    }

    /**
     * Runs one requested night: skips it, or triages, scores and persists it.
     *
     * @param date the night to run
     * @param run  the values the run shares across its nights
     * @return the night's response row and Claude call count
     */
    private NightOutcome runNight(LocalDate date, RunContext run) {
        TonightWindow window = computeWindowForDate(date);

        // ⚠️ A night whose window has already ended is never run, and this guard exists
        // because selecting the night *in progress* is what made it reachable. The preview's
        // first night now names a window that ends rather than one that starts, so a modal
        // opened at 02:00 offers D-1 — and if the user clicks Run at 08:00, D-1 is no longer
        // the current night. Without this it would take the future-night branch below,
        // fabricate a flat 50% cloud, spend a Claude call, and hand the result to
        // replaceNightResults — which deletes before it inserts. Last night's *measured*
        // results would be replaced by assumed ones. Skipping writes nothing at all: clearing
        // the night would destroy the same rows by a different route.
        if (window.dawn().toInstant().isBefore(clock.instant())) {
            return skipClosedNight(date, window);
        }

        double maxKp = maxKpInWindow(run.kpForecast(), window);

        if (maxKp < 1.0) {
            return skipQuietNight(date, maxKp, run);
        }

        AlertLevel level = AlertLevel.fromKp(maxKp);
        int bortleThreshold = (level == AlertLevel.STRONG)
                ? properties.getBortleThreshold().getStrong()
                : properties.getBortleThreshold().getModerate();

        List<LocationEntity> candidates = locationRepository
                .findByBortleClassLessThanEqualAndEnabledTrue(bortleThreshold);

        if (candidates.isEmpty()) {
            return skipNightWithoutCandidates(date, bortleThreshold, maxKp, run);
        }

        return scoreNight(date, window, level, maxKp, candidates, run);
    }

    /**
     * Skips a night whose window has already ended, writing nothing.
     *
     * @param date   the night
     * @param window the night's dark window
     * @return a {@code window_closed} outcome with no Claude call
     */
    private NightOutcome skipClosedNight(LocalDate date, TonightWindow window) {
        LOG.info("Aurora forecast {}: window closed at {} — skipping, results left intact",
                date, window.dawn());
        return new NightOutcome(new AuroraForecastRunResponse.NightResult(
                date, "window_closed", 0, 0, 0.0,
                "That night has already ended — its stored results were left untouched"), 0);
    }

    /**
     * Clears a night with no significant geomagnetic activity.
     *
     * @param date  the night
     * @param maxKp the night's highest forecast Kp
     * @param run   the values the run shares across its nights
     * @return a {@code no_activity} outcome with no Claude call
     */
    private NightOutcome skipQuietNight(LocalDate date, double maxKp, RunContext run) {
        LOG.info("Aurora forecast {}: Kp={} — no significant activity", date, maxKp);
        resultWriter.replaceNightResults(date, List.of(), run.simulated());
        return new NightOutcome(new AuroraForecastRunResponse.NightResult(
                date, "no_activity", 0, 0, maxKp, "No significant geomagnetic activity"), 0);
    }

    /**
     * Clears a night with no Bortle-eligible location.
     *
     * @param date            the night
     * @param bortleThreshold the Bortle threshold that matched nothing
     * @param maxKp           the night's highest forecast Kp
     * @param run             the values the run shares across its nights
     * @return a {@code no_eligible_locations} outcome with no Claude call
     */
    private NightOutcome skipNightWithoutCandidates(LocalDate date, int bortleThreshold, double maxKp,
            RunContext run) {
        LOG.info("Aurora forecast {}: no Bortle-eligible locations (threshold={})",
                date, bortleThreshold);
        resultWriter.replaceNightResults(date, List.of(), run.simulated());
        return new NightOutcome(new AuroraForecastRunResponse.NightResult(
                date, "no_eligible_locations", 0, 0, maxKp,
                "No dark-sky locations available (Bortle threshold = " + bortleThreshold + ")"), 0);
    }

    /**
     * Triages, scores and persists a night that has eligible locations.
     *
     * @param date       the night
     * @param window     the night's dark window
     * @param level      the night's alert level
     * @param maxKp      the night's highest forecast Kp
     * @param candidates the Bortle-eligible locations
     * @param run        the values the run shares across its nights
     * @return the night's outcome; one Claude call when any location was viable, else none
     */
    private NightOutcome scoreNight(LocalDate date, TonightWindow window, AlertLevel level, double maxKp,
            List<LocationEntity> candidates, RunContext run) {
        WeatherTriageService.TriageResult triage = triageFor(date, candidates, run);

        // Unsampled places (cloud forecast fetch failed) get no result row at all: no cloud was
        // read, so neither a 1★ template nor a Claude score would be true.
        if (!triage.unsampled().isEmpty()) {
            LOG.warn("Aurora forecast {}: {} location(s) not assessed — cloud forecast unavailable",
                    date, triage.unsampled().size());
        }

        AuroraNightRows.NightRowContext rowContext = new AuroraNightRows.NightRowContext(
                date, run.startedAt(), level, maxKp, run.simulated());

        // Collect triage-rejected locations as 1★ template results
        List<AuroraForecastResultEntity> nightResults = AuroraNightRows.triageTemplateRows(triage, rowContext);

        // Claude call for viable locations
        List<AuroraForecastScore> claudeScores = List.of();
        int claudeCalls = 0;
        if (!triage.viable().isEmpty()) {
            claudeScores = scoreViableLocations(date, window, level, maxKp, triage, run);
            claudeCalls = 1;
            nightResults.addAll(AuroraNightRows.claudeRows(claudeScores, rowContext));
        }

        resultWriter.replaceNightResults(date, nightResults, run.simulated());

        String nightStatus = AuroraNightRows.nightStatus(triage);
        String nightSummary = AuroraNightRows.nightSummary(triage, claudeScores);
        AuroraForecastRunResponse.NightResult result = new AuroraForecastRunResponse.NightResult(
                date, nightStatus,
                claudeScores.size(), triage.rejected().size(),
                maxKp, nightSummary);

        LOG.info("Aurora forecast {}: {} Claude-scored, {} triaged, status={}",
                date, claudeScores.size(), triage.rejected().size(), nightStatus);
        return new NightOutcome(result, claudeCalls);
    }

    /**
     * Weather triage — real for the night in progress or next up, optimistic defaults for the ones
     * after it.
     *
     * <p>⚠️ This equality had to move with the preview's selection, not
     * after it: WeatherTriageService reads the next TRIAGE_LOOKAHEAD_HOURS from now, so it
     * can only say something true about a window that overlaps them. Keyed to the calendar
     * date, at 02:00 this branch took the *real* triage path for a window ~19 h away and
     * persisted "no clear window in the aurora hours" from cloud that had nothing to do
     * with it. Keyed to the night in progress, the lookahead lands inside the window —
     * though note that is arithmetic (02:00 + 6 h against a window ending 03:25), not
     * something a test pins: WeatherTriageService takes no Clock and is mocked here, so a
     * change to TRIAGE_LOOKAHEAD_HOURS would break the overlap silently.
     *
     * <p>Known and deliberately unchanged: from mid-afternoon the current night is still
     * hours out, so the lookahead does not reach it either. That is a triage-window
     * question rather than a night-selection one — see aurora-night-selection.md.
     *
     * @param date       the night
     * @param candidates the Bortle-eligible locations
     * @param run        the values the run shares across its nights
     * @return real triage for the current night, the optimistic stand-in otherwise
     */
    private WeatherTriageService.TriageResult triageFor(LocalDate date, List<LocationEntity> candidates,
            RunContext run) {
        return date.equals(run.currentNight())
                ? weatherTriage.triage(candidates)
                : AuroraNightRows.futureNightTriage(candidates);
    }

    /**
     * Calls Claude once for a night's viable locations.
     *
     * @param date   the night
     * @param window the night's dark window
     * @param level  the night's alert level
     * @param maxKp  the night's highest forecast Kp
     * @param triage the night's triage outcome (its viable list is not empty)
     * @param run    the values the run shares across its nights
     * @return Claude's scores for the viable locations
     */
    private List<AuroraForecastScore> scoreViableLocations(LocalDate date, TonightWindow window,
            AlertLevel level, double maxKp, WeatherTriageService.TriageResult triage, RunContext run) {
        LOG.info("Aurora forecast {}: Claude call for {} location(s) — level={}, Kp={}",
                date, triage.viable().size(), level, maxKp);
        return claudeInterpreter.interpret(
                level, triage.viable(), triage.cloudByLocation(),
                run.spaceWeather(), TriggerType.FORECAST_LOOKAHEAD, window);
    }

    /**
     * Returns all stored aurora forecast results for the given night.
     *
     * @param date the night to retrieve
     * @return list of DTOs, one per location scored or triaged
     */
    public List<AuroraForecastResultDto> getResultsForDate(LocalDate date) {
        return resultRepository.findByForecastDateAndSimulatedFalse(date).stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    /**
     * Returns the dates of real (non-simulated) nights worth a map row: those whose best stored
     * rating is at least {@link #MIN_OFFERED_NIGHT_STARS}. A quiet run yields no date.
     *
     * @return sorted list of ISO date strings
     */
    public List<String> getAvailableDates() {
        return resultRepository.findForecastDatesWithMinStarsExcludingSimulated(MIN_OFFERED_NIGHT_STARS).stream()
                .map(LocalDate::toString)
                .collect(Collectors.toList());
    }

    // -------------------------------------------------------------------------
    // Internal helpers
    // -------------------------------------------------------------------------

    /**
     * Computes the dark window (nautical dusk → nautical dawn) for the given date.
     *
     * <p>Nautical twilight (−12°) is approximated by applying a
     * {@value #NAUTICAL_BUFFER_MINUTES}-minute buffer to civil twilight (−6°).
     *
     * @param date the date whose evening dark period to compute
     * @return the dark window for that night
     */
    TonightWindow computeWindowForDate(LocalDate date) {
        ZoneId utc = ZoneId.of("UTC");
        LocalDateTime dusk = solarCalculator.civilDusk(DURHAM_LAT, DURHAM_LON, date, utc)
                .plusMinutes(NAUTICAL_BUFFER_MINUTES);
        LocalDateTime dawn = nauticalDawn(date.plusDays(1), utc);
        return new TonightWindow(dusk.atZone(utc), dawn.atZone(utc));
    }

    /**
     * Returns the maximum Kp value from forecast windows that overlap the dark window.
     *
     * @param forecast   NOAA Kp forecast (3-day horizon)
     * @param window     the night's dark period
     * @return max forecast Kp, or 0.0 if no overlapping windows
     */
    double maxKpInWindow(List<KpForecast> forecast, TonightWindow window) {
        return forecast.stream()
                .filter(f -> window.overlaps(f.from(), f.to()))
                .mapToDouble(KpForecast::kp)
                .max()
                .orElse(0.0);
    }

    /**
     * Maps a NOAA Kp value to the NOAA G-scale label.
     *
     * @param kp the Kp index (0–9)
     * @return G-scale string ("G1"–"G5") or null if below the G1 threshold
     */
    String gScaleFromKp(double kp) {
        return AlertLevel.gScaleFromKp(kp);
    }

    /**
     * Builds a human-readable date label for the night selector popup.
     *
     * @param date   the calendar date
     * @param offset nights from the current one (0 = tonight, 1 = tomorrow, 2+ = day name)
     * @return formatted label
     */
    String buildDateLabel(LocalDate date, int offset) {
        String dayName = date.getDayOfWeek().getDisplayName(TextStyle.SHORT, Locale.UK);
        String monthName = date.getMonth().getDisplayName(TextStyle.SHORT, Locale.UK);
        String formatted = dayName + " " + date.getDayOfMonth() + " " + monthName;
        return switch (offset) {
            case 0 -> "Tonight — " + formatted;
            case 1 -> "Tomorrow — " + formatted;
            default -> formatted;
        };
    }

    /**
     * Builds the one-line Kp summary shown in the night selector.
     *
     * @param maxKp     highest forecast Kp for the window
     * @param forecast  full Kp forecast list
     * @param window    the night's dark period
     * @param level     derived alert level
     * @return formatted summary
     */
    String buildKpSummary(double maxKp, List<KpForecast> forecast, TonightWindow window,
            AlertLevel level) {
        if (maxKp < 1.0 || level == AlertLevel.QUIET) {
            return String.format("Quiet — Kp %.0f", maxKp);
        }
        if (maxKp < properties.getTriggers().getKpThreshold()) {
            return String.format("Minor activity — Kp %.0f", maxKp);
        }

        // Find the window that contains the peak Kp
        KpForecast peak = forecast.stream()
                .filter(f -> window.overlaps(f.from(), f.to()))
                .max(Comparator.comparingDouble(KpForecast::kp))
                .orElse(null);

        if (peak != null) {
            return String.format("Kp %.0f expected %s–%s",
                    maxKp,
                    TIME_FMT.format(peak.from()),
                    TIME_FMT.format(peak.to()));
        }

        return String.format("Kp %.0f expected tonight", maxKp);
    }

    /**
     * Converts an entity to a DTO for the map view API response.
     *
     * <p>{@code nightStart}/{@code nightEnd} are derived per this result's own
     * {@link AuroraForecastResultEntity#getForecastDate()} via {@link #computeWindowForDate},
     * never {@code AuroraPollingJob.calculateTonightWindow(now)} — that method answers for an
     * instant, not a date, and handed the current one it would pin <em>tonight's</em> window onto a
     * result for any other date. A stored result for a past or future night must carry that night's
     * own window.
     *
     * @param entity the stored aurora result
     * @return the DTO with all location fields inlined
     */
    private AuroraForecastResultDto toDto(AuroraForecastResultEntity entity) {
        LocationEntity loc = entity.getLocation();
        TonightWindow window = computeWindowForDate(entity.getForecastDate());
        return new AuroraForecastResultDto(
                loc.getId(),
                loc.getName(),
                loc.getLat(),
                loc.getLon(),
                loc.getBortleClass(),
                entity.getStars(),
                entity.getSummary(),
                entity.getFactors(),
                entity.isTriaged(),
                entity.getTriageReason(),
                entity.getAlertLevel(),
                entity.getMaxKp() != null ? entity.getMaxKp() : 0.0,
                window.dusk().toLocalDateTime(),
                window.dawn().toLocalDateTime());
    }
}
