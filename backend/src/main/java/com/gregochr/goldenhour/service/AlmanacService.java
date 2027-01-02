package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.service.comingup.ComingUpAssembler;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.LogSanitizer;
import com.gregochr.goldenhour.util.Rewind;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Assembles the "Coming up" almanac feed from every {@link AlmanacSource}.
 *
 * <p><strong>Why this does not go through {@code HotTopicAggregator}.</strong> Three reasons, any
 * one of which would be enough. Some of its strategies read signals held for only a few days, so
 * they cannot cover ninety whatever range they are handed. It applies a travel-day filter, which is a "should you go
 * out tonight" concern that would silently delete a solstice. And it honours a simulation override
 * that exists for demoing the Plan tab — a feed quietly serving simulated tides months out is
 * exactly the failure the degrade rule is written to prevent.
 *
 * <p><strong>The cache is a whole-value swap, and it is not the briefing's carrier pattern.</strong>
 * CLAUDE.md's warning about build-time enrichment does not apply here — that trap is specific to
 * {@code HotTopic} fields written into {@code daily_briefing_cache} and then discarded when the
 * serve path recomputes topics live. This feed has no separate build path and nothing persisted:
 * each of two {@link AtomicReference} slots holds a fully-formed day's answer, and a request either
 * finds today's or rebuilds the whole thing. A slot's value is only ever replaced whole, so there is
 * no way for half a payload to survive into the next day.
 *
 * <p>Everything here is ephemeris arithmetic and DB reads, so a miss is not worth defending against
 * with a stampede lock on a new day — two concurrent requests both build, both write, and the
 * answers are identical because they are pure functions of the date and the stored data. A build is
 * not free, though (the tide-magnitude history is a three-year scan), so the cache is also
 * <b>warmed</b> rather than left to the first reader of the day: {@link #refresh()} rebuilds and
 * swaps it in at the tail of every pipeline cycle (so the chronology the Glance tab and Ask read
 * is never left at the day's first build) and once at startup (a restart drops the in-memory cache).
 *
 * <p><strong>Eligibility (plan §2 D1, amended by coming-up-near-term-plan.md).</strong> An almanac
 * event becomes a {@link ComingUpEntry} for as long as it has not ended ({@code endDate} is today or
 * later) — including a short event wholly inside the next four days, whose card carries the prose the
 * four-day tiles cannot. One exception runs past the date ({@code meteor-morning-after-plan.md}): an entry whose
 * source gives a {@link AlmanacSource#listedUntil} still to come stays listed until then, so a meteor shower best
 * before dawn is still there after midnight. A cached feed holding such an entry stops answering at that moment.
 * The tiles stay as a pointer to the card. Coincident events (a supermoon
 * inside a run) are merged through the ordinary eligible-pair path.
 * {@code build} itself stays raw and unfiltered: it is the per-source merge every existing test
 * asserts on directly.
 */
@Service
public class AlmanacService {

    private static final Logger LOG = LoggerFactory.getLogger(AlmanacService.class);

    /** Default feed length, and the horizon the tide fetch window is sized to serve. */
    public static final int DEFAULT_DAYS = 90;

    /** Shortest feed a caller may ask for. */
    public static final int MIN_DAYS = 1;

    /**
     * Longest feed a caller may ask for.
     *
     * <p>Above the tide fetch horizon the extra days are honest but thin — dates with no figures —
     * and the ceiling exists so a caller cannot turn a cheap read into a year of day-by-day lunar
     * arithmetic by passing a large number.
     */
    public static final int MAX_DAYS = 365;

    private final List<AlmanacSource> sources;
    private final Clock clock;
    private final ComingUpAssembler assembler;
    private final Executor warmExecutor;

    /** Today's fully-built default-length feed, or null before the first build of the day. */
    private final AtomicReference<CachedFeed> defaultSlot = new AtomicReference<>();

    /**
     * The one slot every other length shares, so that asking for one can never displace the default feed,
     * nor the default feed it. The two are never compared.
     */
    private final AtomicReference<CachedFeed> otherSlot = new AtomicReference<>();

    /** Serialises {@link #refresh()} — see the note inside it. */
    private final Object refreshLock = new Object();

    /** How long a feed with a source or a read missing is served before a reader rebuilds it. */
    static final Duration RETRY_THIN_AFTER = Duration.ofMinutes(5);

    /**
     * One day's built feed, keyed by the day it was built for and the length asked for.
     *
     * @param builtFor      the date the feed starts at
     * @param days          the number of days requested
     * @param builtAt       when it was built, or last kept over a thinner rebuild
     * @param response      the assembled response
     * @param failedSources how many sources contributed nothing to it
     * @param events        which events it was built from
     * @param revisions     each source's {@link AlmanacSource#revision()} before the build; null if one failed
     * @param carriedUntil  when the first entry listed past its own date leaves, or null when none is carried
     */
    private record CachedFeed(LocalDate builtFor, int days, Instant builtAt, ComingUpResponse response,
            int failedSources, List<EventKey> events, List<Object> revisions, Instant carriedUntil) {

        /** Whether a reader asking for {@code wanted} days today can be answered from this feed. */
        boolean answers(LocalDate today, int wanted, Instant now, List<Object> current) {
            if (!revisedAs(current)) {
                return false;
            }
            boolean thin = failedSources > 0 || response.degraded();
            // The age either way round, so a clock stepping back does not hold a thin feed longer.
            return isFor(today, wanted, now)
                    && !(thin && Duration.between(builtAt, now).abs().compareTo(RETRY_THIN_AFTER) > 0);
        }

        /** Whether the sources still stand as this feed was built from them; true when that cannot be read. */
        boolean revisedAs(List<Object> current) {
            return current == null || current.equals(revisions);
        }

        /** Whether this is today's feed of that length and nothing carried in it has left. */
        boolean isFor(LocalDate today, int wanted, Instant now) {
            return sameDay(today, wanted) && !expired(now);
        }

        private boolean sameDay(LocalDate today, int wanted) {
            return builtFor.isEqual(today) && days == wanted;
        }

        /** Whether a carried entry has reached its end, which makes this as stale as another day's feed. */
        private boolean expired(Instant now) {
            return carriedUntil != null && !now.isBefore(carriedUntil);
        }

        /**
         * Whether this feed should stay in place of {@code fresh}: same day and length, nothing carried in this
         * one has left, and {@code fresh} lost more, a whole source counting for more than a failed read inside an
         * entry. A failed read alone does not hold back new dates.
         */
        boolean isFullerThan(CachedFeed fresh, Instant now) {
            if (expired(now) || !fresh.sameDay(builtFor, days)
                    || revisions != null && fresh.revisions != null && !revisions.equals(fresh.revisions)) {
                return false;
            }
            if (failedSources != fresh.failedSources) {
                return failedSources < fresh.failedSources;
            }
            return !response.degraded() && fresh.response.degraded() && events.equals(fresh.events);
        }

        CachedFeed keptAt(Instant now) {
            return new CachedFeed(builtFor, days, now, response, failedSources, events, revisions, carriedUntil);
        }
    }

    /** The identity of an event a feed was built from. */
    private record EventKey(String type, LocalDate start, LocalDate end) { }

    /**
     * Constructs an {@code AlmanacService}.
     *
     * @param sources   every almanac source Spring can find
     * @param clock     supplies "today" — the feed's first day and its cache key — resolved in
     *                  {@code Europe/London} by {@link ForecastHorizon}
     * @param assembler grows each eligible event to the full chronology entry shape (plan §5 P2)
     */
    @Autowired
    public AlmanacService(List<AlmanacSource> sources, Clock clock, ComingUpAssembler assembler) {
        this(sources, clock, assembler, Executors.newVirtualThreadPerTaskExecutor());
    }

    /**
     * Constructs an {@code AlmanacService} with an explicit executor for the startup warm, so a test
     * can run it inline.
     *
     * @param sources           every almanac source Spring can find
     * @param clock             supplies "today"
     * @param assembler         grows each eligible event to the full chronology entry shape
     * @param warmExecutor      where the startup warm runs — never the main thread
     */
    AlmanacService(List<AlmanacSource> sources, Clock clock, ComingUpAssembler assembler,
            Executor warmExecutor) {
        this.sources = List.copyOf(sources);
        this.clock = clock;
        this.assembler = assembler;
        this.warmExecutor = warmExecutor;
    }

    /**
     * Returns the feed for the default horizon starting today.
     *
     * @return the assembled response
     */
    public ComingUpResponse getFeed() {
        return getFeed(DEFAULT_DAYS);
    }

    /**
     * Returns the feed for the given number of days starting today.
     *
     * @param days feed length, clamped to {@value #MIN_DAYS}..{@value #MAX_DAYS}
     * @return the assembled response
     */
    public ComingUpResponse getFeed(int days) {
        int clamped = Math.clamp(days, MIN_DAYS, MAX_DAYS);
        // The UK civil date, for the same reason the rest of the app counts days that way: every
        // entry in this feed is a UK-dated event — a spring tide run, an equinox, an NLC season.
        // On a UTC anchor, for the hour *after* UK midnight in summer — 23:00–00:00 UTC, which is
        // 00:00–01:00 BST — the feed opened on the UK's *yesterday*, so something that had already
        // happened could lead a list headed "Coming up".
        // It also keys the cache, which therefore turned over an hour late for the same reason.
        // "Today" and "now" are always one instant: a feed must not be built for one day and judged at another.

        // An admin's rewind (X-Rewind-To) turns the clock bean back for one request. That request
        // must neither read the day cache — built for the real today — nor write into it, or the
        // rewound feed would be served to everyone until the next real request happened to miss.
        if (Rewind.isActive()) {
            Instant at = clock.instant();
            LocalDate rewoundDay = ukDayOf(at);
            return assemble(rewoundDay, rewoundDay.plusDays(clamped - 1L), at).response();
        }

        AtomicReference<CachedFeed> slot = clamped == DEFAULT_DAYS ? defaultSlot : otherSlot;
        CachedFeed cached = slot.get();
        Instant now = clock.instant();
        LocalDate today = ukDayOf(now);
        List<Object> current = revisions();
        if (cached != null && cached.answers(today, clamped, now, current)) {
            return cached.response();
        }

        // A thin feed that has expired is still standing: one reader claims the retry by restarting its
        // wait, and the rest are answered from it meanwhile. If that build throws, the wait has already
        // restarted, so the next try comes one interval later.
        // Only for that: a claimed copy keeps its old revisions, so after a change it would answer nobody and each
        // reader would take it over from the one still building. There, the first to finish fills the slot.
        if (cached != null && cached.isFor(today, clamped, now) && cached.revisedAs(current)) {
            CachedFeed claimed = cached.keptAt(now);
            if (!slot.compareAndSet(cached, claimed)) {
                return cached.response();
            }
            cached = claimed;
        }

        CachedFeed fresh = buildFeed(today, clamped, now);
        // A thinner rebuild never pushes a fuller feed out of the slot; keeping it restarts its wait.
        if (cached != null && cached.isFullerThan(fresh, fresh.builtAt())) {
            slot.compareAndSet(cached, cached.keptAt(fresh.builtAt()));
            return cached.response();
        }
        // Fill the slot only if it is still the one this reader found wanting. A refresh() that
        // landed while this build ran was built from newer data (the pipeline tail runs it after a
        // cycle has written), so it must win; a plain set would put this older answer over it until
        // the next cycle. A lost race still returns what was built — correct when it started.
        slot.compareAndSet(cached, fresh);
        return fresh.response();
    }

    /** The UK civil date of an instant, by the one rule for "today". */
    private static LocalDate ukDayOf(Instant now) {
        return ForecastHorizon.today(Clock.fixed(now, ZoneOffset.UTC));
    }

    /** Assembles today's feed of the given length, ready to cache, stamped when the build ends. */
    private CachedFeed buildFeed(LocalDate today, int days, Instant now) {
        // Read before the build, so a change that lands during it is seen by the next reader.
        List<Object> revisions = revisions();
        Assembled assembled = assemble(today, today.plusDays(days - 1L), now);
        return new CachedFeed(today, days, clock.instant(), assembled.response(), assembled.failedSources(),
                assembled.events(), revisions, assembled.carriedUntil());
    }

    /** Every source's revision, or null when one cannot be read, which says nothing either way. */
    private List<Object> revisions() {
        List<Object> revisions = new ArrayList<>(sources.size());
        for (AlmanacSource source : sources) {
            try {
                revisions.add(source.revision());
            } catch (RuntimeException e) {
                LOG.warn("Almanac source {} could not give its revision: {}",
                        source.getClass().getSimpleName(), e.toString());
                return null;
            }
        }
        return revisions;
    }

    /**
     * Rebuilds today's default-horizon feed and swaps it into the cache.
     *
     * <p><b>Build first, then replace.</b> The new response is fully assembled before the one
     * swap of the default slot, so a reader arriving during the build is served the previous answer rather
     * than finding an empty slot and paying for a build of its own; contrast {@link #evict()}, which
     * empties it. A failed build throws and leaves the previous cache exactly as it was.
     *
     * <p>Called after every pipeline cycle's run has finished (so the chronology is rebuilt from
     * the data the cycle has just written rather than staying as the day's first request left it)
     * and once at application start. Refuses to run on a thread with an admin rewind set —
     * the same guard {@link #getFeed(int)} has, since a rewound clock would build the wrong day's
     * feed and put it where everyone reads — although neither caller can have one.
     *
     * @return true when the cache was replaced; false when the warm was refused for a rewind, or when a
     *         source or a read failed and a fuller feed for today was kept instead
     */
    public boolean refresh() {
        if (Rewind.isActive()) {
            LOG.warn("Almanac refresh skipped: an admin rewind is set on this thread");
            return false;
        }
        // One refresh at a time. The startup warm and a pipeline tail, or two tails, can overlap
        // on their virtual threads; built independently, whichever FINISHED last would publish,
        // and a build that captured older data can finish last. Serialising them makes the one
        // that STARTED last — on the newest data — also the one that publishes last. Readers never
        // wait: getFeed() takes no lock, and a miss-build there compare-and-sets around this.
        synchronized (refreshLock) {
            Instant now = clock.instant();
            LocalDate today = ukDayOf(now);
            long started = System.nanoTime();
            CachedFeed fresh = buildFeed(today, DEFAULT_DAYS, now);
            ComingUpResponse built = fresh.response();
            // A source or a read that failed leaves a hole the build papers over (a thinner card beats an
            // empty tab). On a cold cache that is still the best answer available — it is what a reader's
            // own miss-build would have cached — but it must never REPLACE a fuller feed already standing
            // for today: the hole would then be served until the next refresh or midnight. The previous
            // feed stays; the next cycle's refresh tries again. Atomic, so a miss-build cannot slip
            // between the comparison and the swap.
            CachedFeed kept = defaultSlot.updateAndGet(current ->
                    current != null && current.isFullerThan(fresh, fresh.builtAt())
                            ? current.keptAt(fresh.builtAt()) : fresh);
            if (kept != fresh) {
                LOG.warn("Almanac refresh for {} kept the previous feed, which is fuller: {} source(s) failed, "
                        + "reads degraded: {}", today, fresh.failedSources(), built.degraded());
                return false;
            }
            LOG.info("Almanac feed refreshed for {} ({} days, {} entries, {} source(s) failed, reads degraded: {}) "
                    + "in {} ms", today, DEFAULT_DAYS, built.entries().size(), fresh.failedSources(),
                    built.degraded(), (System.nanoTime() - started) / 1_000_000L);
        }
        return true;
    }

    /**
     * Warms the cache once the application is up, off the main thread.
     *
     * <p>A restart drops the in-memory feed, so without this the first reader after every deploy pays
     * for the whole build. A failure is logged and ignored: the feed then builds on first request
     * exactly as it did before the warm existed.
     */
    @EventListener(ApplicationReadyEvent.class)
    public void warmOnStartup() {
        try {
            warmExecutor.execute(() -> {
                try {
                    refresh();
                } catch (RuntimeException e) {
                    LOG.warn("Almanac startup warm failed — the feed will build on first request: {}",
                            e.toString());
                }
            });
        } catch (RuntimeException e) {
            LOG.warn("Almanac startup warm could not be dispatched: {}", e.toString());
        }
    }

    /**
     * Builds the raw almanac events for an explicit range, bypassing the cache and the eligibility
     * filter.
     *
     * @param from first day, inclusive
     * @param to   last day, inclusive
     * @return every source's events, merged and sorted ascending — unfiltered
     */
    List<AlmanacEvent> build(LocalDate from, LocalDate to) {
        return buildCounting(from, to).events();
    }

    /**
     * The raw events, how many sources failed to contribute to them, and the {@link AlmanacSource#listedUntil} of
     * each event that ended before the range began.
     */
    private record Built(List<AlmanacEvent> events, int failedSources, Map<AlmanacEvent, Instant> listedUntil) { }

    /** What {@link #assemble} produced, with the failure count and the events it was built from. */
    private record Assembled(ComingUpResponse response, int failedSources, List<EventKey> events,
            Instant carriedUntil) { }

    private Built buildCounting(LocalDate from, LocalDate to) {
        List<AlmanacEvent> all = new ArrayList<>();
        Map<AlmanacEvent, Instant> listedUntil = new HashMap<>();
        int failed = 0;
        for (AlmanacSource source : sources) {
            try {
                List<AlmanacEvent> found = typed(source, source.events(from, to));
                for (AlmanacEvent event : found) {
                    if (event.endDate().isBefore(from)) {
                        source.listedUntil(event).ifPresent(until -> listedUntil.put(event, until));
                    }
                }
                all.addAll(found);
            } catch (RuntimeException e) {
                // One source failing must not blank the feed. A missing tide run is a smaller
                // problem than an empty Coming-up tab, and the alternative — letting it propagate —
                // would make the whole feed hostage to the one source that touches the database.
                failed++;
                LOG.warn("Almanac source {} failed for {}..{}: {}",
                        source.getClass().getSimpleName(), from, to, e.toString());
            }
        }
        return new Built(all.stream().sorted().toList(), failed, listedUntil);
    }

    /**
     * Leaves out, with a log line, any event with no type: the feed switches and sorts on it, so one
     * such event would fail the whole response.
     */
    private static List<AlmanacEvent> typed(AlmanacSource source, List<AlmanacEvent> events) {
        List<AlmanacEvent> kept = new ArrayList<>(events.size());
        for (AlmanacEvent event : events) {
            if (event.type() == null) {
                LOG.warn("Almanac source {} gave an event with no type for {}..{}; left out: {}",
                        source.getClass().getSimpleName(), event.startDate(), event.endDate(),
                        LogSanitizer.sanitize(event.title()));
            } else {
                kept.add(event);
            }
        }
        return kept;
    }

    /**
     * Builds the response for an explicit range: the raw merge, filtered to eligible entries and
     * grown to the full chronology shape by {@link ComingUpAssembler}. An event is eligible while it
     * has not ended ({@code endDate} is not before {@code builtFor}), however near, or while its source's
     * {@link AlmanacSource#listedUntil} is after {@code now}.
     *
     * @param builtFor the date the feed starts at — also the response's {@code builtFor}
     * @param to       last day, inclusive
     * @param now      the moment the feed is built at, the same one {@code builtFor} was read from
     * @return the assembled response
     */
    private Assembled assemble(LocalDate builtFor, LocalDate to, Instant now) {
        Built built = buildCounting(builtFor, to);
        Map<AlmanacEvent, Instant> listedUntil = built.listedUntil();
        List<AlmanacEvent> eligible = built.events().stream()
                .filter(event -> !event.endDate().isBefore(builtFor)
                        || listedUntil.containsKey(event) && listedUntil.get(event).isAfter(now))
                .toList();
        Instant carriedUntil = eligible.stream()
                .filter(event -> event.endDate().isBefore(builtFor))
                .map(listedUntil::get)
                .min(Comparator.naturalOrder())
                .orElse(null);
        ComingUpResponse core = assembler.assemble(builtFor, eligible);
        return new Assembled(core, built.failedSources(), eligible.stream()
                .map(event -> new EventKey(event.type(), event.startDate(), event.endDate()))
                .toList(), carriedUntil);
    }

    /**
     * Drops the cached feed when the meteor peak dates are reloaded, so the next request shows the new
     * peaks rather than the ones built before.
     */
    @EventListener(MeteorPeakCalendarReloaded.class)
    public void onMeteorPeakCalendarReloaded() {
        evict();
    }

    /**
     * Drops the cached feed so the next request rebuilds.
     *
     * <p>Exists for the admin refresh path and for tests; the feed otherwise turns over on its own
     * at the date roll.
     */
    public void evict() {
        defaultSlot.set(null);
        otherSlot.set(null);
    }
}
