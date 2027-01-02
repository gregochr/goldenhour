package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationSeasonEntity;
import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.model.SeasonDto;
import com.gregochr.goldenhour.model.SeasonWindow;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.MonthDay;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalInt;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * The one answer to "is a season on?" (docs/engineering/place-highlights-plan.md D2). It holds one in-memory snapshot
 * of the seasons and their links, reloaded after a write commits ({@link #invalidate()}) and at most
 * {@link #TTL} old, so rows added by SQL appear too. A season touches no rating, verdict or pick.
 */
@Service
public class SeasonCalendar {

    /** The longest a snapshot is used before it is read again. */
    static final Duration TTL = Duration.ofSeconds(60);

    private static final Logger LOG = LoggerFactory.getLogger(SeasonCalendar.class);

    private final SeasonRepository seasonRepository;
    private final LocationSeasonRepository linkRepository;
    private final ServedBriefingEpoch servedEpoch;
    private final Clock clock;

    private final AtomicLong version = new AtomicLong();
    private final AtomicReference<Snapshot> cached = new AtomicReference<>();

    /**
     * One season with its parsed days.
     *
     * @param entity the row
     * @param start  usual first day
     * @param end    usual last day
     */
    private record Season(SeasonEntity entity, MonthDay start, MonthDay end) {
    }

    /**
     * A season's reports that are still current.
     *
     * @param outOn  the "out" date, or null
     * @param overOn the "over" date, or null
     */
    record CurrentReports(LocalDate outOn, LocalDate overOn) {
    }

    /**
     * Everything read at one moment.
     *
     * @param seasons      readable seasons, by start day then code
     * @param withPlaces   ids of seasons that an enabled place has
     * @param byLocation   each place's seasons, in the order of {@code seasons}
     * @param loadedAt     when it was read
     * @param version      the write count it was read at
     */
    private record Snapshot(List<Season> seasons, Set<Long> withPlaces, Map<Long, List<PlaceSeason>> byLocation,
            Instant loadedAt, long version) {
    }

    /**
     * Constructs the calendar.
     *
     * @param seasonRepository the seasons
     * @param linkRepository   the place links
     * @param servedEpoch      bumped with the snapshot, so a served briefing is not held over a change
     * @param clock            supplies "now"
     */
    public SeasonCalendar(SeasonRepository seasonRepository, LocationSeasonRepository linkRepository,
            ServedBriefingEpoch servedEpoch, Clock clock) {
        this.seasonRepository = seasonRepository;
        this.linkRepository = linkRepository;
        this.servedEpoch = servedEpoch;
        this.clock = clock;
    }

    /**
     * Marks the snapshot stale, after the surrounding transaction commits or immediately when there is none, and
     * bumps the served epoch. A rolled-back write changes nothing.
     */
    public void invalidate() {
        servedEpoch.bump();
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    version.incrementAndGet();
                }
            });
        } else {
            version.incrementAndGet();
        }
    }

    /**
     * The seasons shown to readers: enabled, with at least one enabled place, by start day.
     *
     * @return the served list
     */
    public List<SeasonDto> served() {
        Snapshot snapshot = snapshot();
        LocalDate today = ForecastHorizon.today(clock);
        return snapshot.seasons().stream()
                .filter(s -> s.entity().isEnabled() && snapshot.withPlaces().contains(s.entity().getId()))
                .map(s -> describe(s, today))
                .toList();
    }

    /**
     * The enabled seasons on at a place on a date.
     *
     * @param locationId the place
     * @param date       the date
     * @return the codes and notes, by start day
     */
    public List<PlaceSeason> at(Long locationId, LocalDate date) {
        Snapshot snapshot = snapshot();
        Map<String, Season> byCode = snapshot.seasons().stream()
                .collect(Collectors.toMap(s -> s.entity().getCode(), s -> s));
        return snapshot.byLocation().getOrDefault(locationId, List.of()).stream()
                .filter(link -> {
                    Season season = byCode.get(link.code());
                    return season.entity().isEnabled() && onAt(season, date);
                })
                .toList();
    }

    /** Whether any window holds the date: a report can carry one across New Year. */
    private static boolean onAt(Season season, LocalDate date) {
        return IntStream.rangeClosed(date.getYear() - 1, date.getYear() + 1)
                .anyMatch(year -> window(season, year).filter(w -> w.contains(date)).isPresent());
    }

    /**
     * The dates a season is on in one year, with that year's report applied.
     *
     * @param code the season
     * @param year the year
     * @return the window, or empty for an unknown or unreadable season or a year the report leaves empty
     */
    public Optional<SeasonWindow> window(String code, int year) {
        return snapshot().seasons().stream()
                .filter(s -> s.entity().getCode().equals(code))
                .findFirst()
                .flatMap(s -> window(s, year));
    }

    /**
     * Every place's seasons, switched-off seasons included so that an edit cannot drop one unseen.
     *
     * @return links by place id; a place with none has no entry
     */
    public Map<Long, List<PlaceSeason>> byLocation() {
        return snapshot().byLocation();
    }

    /**
     * The served form of any readable season, for the admin list.
     *
     * @param row the season
     * @return its wording and windows, or an empty description when its days cannot be read
     */
    SeasonDto describe(SeasonEntity row) {
        return parse(row)
                .map(s -> describe(s, ForecastHorizon.today(clock)))
                .orElseGet(() -> new SeasonDto(row.getCode(), row.getLabel(), row.getIcon(), "", null, List.of()));
    }

    /**
     * The reports Operations shows and offers to clear, by the same rule as the served wording.
     *
     * @param row the season
     * @return the current dates, each null when there is none or the row's days cannot be read
     */
    CurrentReports currentReports(SeasonEntity row) {
        return parse(row)
                .map(s -> current(s, ForecastHorizon.today(clock)))
                .orElseGet(() -> new CurrentReports(null, null));
    }

    private static SeasonDto describe(Season season, LocalDate today) {
        SeasonEntity row = season.entity();
        List<SeasonWindow> windows = new ArrayList<>(3);
        // Last year's only while a report still has it on.
        window(season, today.getYear() - 1).filter(w -> !w.end().isBefore(today)).ifPresent(windows::add);
        window(season, today.getYear()).ifPresent(windows::add);
        window(season, today.getYear() + 1).ifPresent(windows::add);
        return new SeasonDto(row.getCode(), row.getLabel(), row.getIcon(),
                SeasonRules.when(season.start(), season.end()), reported(season, today), windows);
    }

    /** The served report in words: the current "out", from its day. */
    private static String reported(Season season, LocalDate today) {
        LocalDate outOn = current(season, today).outOn();
        return outOn == null || outOn.isAfter(today) ? null : SeasonRules.beganOn(outOn, today);
    }

    /**
     * The reports that still say something. "Out" stands until "over" is reached for the same season, for the rest of
     * its calendar year and for as long as the window it opened lasts; "over" stands for the rest of its calendar
     * year. A date still to come counts; one too far from the usual dates never does.
     */
    private static CurrentReports current(Season season, LocalDate today) {
        LocalDate outOn = season.entity().getOutOn();
        LocalDate overOn = season.entity().getOverOn();
        OptionalInt outYear = year(season, season.start(), outOn);
        OptionalInt overYear = year(season, season.end(), overOn);
        boolean ended = overYear.isPresent() && !overOn.isAfter(today) && overYear.equals(outYear);
        boolean out = outYear.isPresent() && !ended && (outOn.getYear() == today.getYear()
                || window(season, outYear.getAsInt()).filter(w -> !w.end().isBefore(today)).isPresent());
        boolean over = overYear.isPresent()
                && (overOn.getYear() == today.getYear() || !overOn.isBefore(today));
        return new CurrentReports(out ? outOn : null, over ? overOn : null);
    }

    private static OptionalInt year(Season season, MonthDay measured, LocalDate reported) {
        return reported == null ? OptionalInt.empty()
                : SeasonRules.reportYear(season.start(), season.end(), measured, reported);
    }

    private static Optional<SeasonWindow> window(Season season, int year) {
        return SeasonRules.window(season.start(), season.end(), season.entity().getOutOn(),
                season.entity().getOverOn(), year);
    }

    private static Optional<Season> parse(SeasonEntity row) {
        Optional<MonthDay> start = SeasonRules.parseDay(row.getStartDay());
        Optional<MonthDay> end = SeasonRules.parseDay(row.getEndDay());
        if (start.isEmpty() || end.isEmpty() || start.get().isAfter(end.get()) || row.getCode() == null
                || row.getLabel() == null || row.getIcon() == null) {
            return Optional.empty();
        }
        return Optional.of(new Season(row, start.get(), end.get()));
    }

    private Snapshot snapshot() {
        Instant now = clock.instant();
        long current = version.get();
        Snapshot snapshot = cached.get();
        // abs: a rewound clock must not hold a snapshot for ever.
        if (snapshot != null && snapshot.version() == current
                && Duration.between(snapshot.loadedAt(), now).abs().compareTo(TTL) < 0) {
            return snapshot;
        }
        Snapshot loaded = load(now, current);
        cached.set(loaded);
        return loaded;
    }

    private Snapshot load(Instant now, long atVersion) {
        List<Season> seasons = new ArrayList<>();
        for (SeasonEntity row : seasonRepository.findAll()) {
            Optional<Season> season = parse(row);
            if (season.isPresent()) {
                seasons.add(season.get());
            } else {
                LOG.warn("Skipping unreadable season row id={} code='{}' start='{}' end='{}'",
                        row.getId(), row.getCode(), row.getStartDay(), row.getEndDay());
            }
        }
        seasons.sort(Comparator.comparing(Season::start).thenComparing(s -> s.entity().getCode()));

        Map<Long, List<LocationSeasonEntity>> links = linkRepository.findAll().stream()
                .collect(Collectors.groupingBy(link -> link.getId().getLocationId()));
        Map<Long, List<PlaceSeason>> byLocation = new LinkedHashMap<>();
        links.forEach((locationId, rows) -> {
            Map<Long, String> notes = new HashMap<>();
            rows.forEach(link -> notes.put(link.getId().getSeasonId(), link.getNote()));
            List<PlaceSeason> placeSeasons = seasons.stream()
                    .filter(s -> notes.containsKey(s.entity().getId()))
                    .map(s -> new PlaceSeason(s.entity().getCode(), notes.get(s.entity().getId())))
                    .toList();
            byLocation.put(locationId, placeSeasons);
        });
        return new Snapshot(List.copyOf(seasons), Set.copyOf(linkRepository.findSeasonIdsWithEnabledPlaces()),
                Map.copyOf(byLocation), now, atVersion);
    }
}
