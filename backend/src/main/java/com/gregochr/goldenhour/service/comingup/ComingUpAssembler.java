package com.gregochr.goldenhour.service.comingup;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.comingup.ComingUpAction;
import com.gregochr.goldenhour.model.comingup.ComingUpBands;
import com.gregochr.goldenhour.model.comingup.ComingUpCounts;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.AlmanacService;
import com.gregochr.goldenhour.service.TideRunBuilder;
import com.gregochr.goldenhour.service.TideService;
import com.gregochr.goldenhour.util.LogSanitizer;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static com.gregochr.goldenhour.service.comingup.CoincidenceMerger.complementary;
import static com.gregochr.goldenhour.service.comingup.CoincidenceMerger.overlaps;
import static com.gregochr.goldenhour.service.comingup.EventFacts.DATE_LABEL;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_KING_TIDE;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_METEOR;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_SEASON;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_SPRING_TIDE;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_SUPERMOON;
import static com.gregochr.goldenhour.service.comingup.EventFacts.isMinorMeteor;
import static com.gregochr.goldenhour.service.comingup.EventFacts.isTideRun;

/**
 * Grows every eligible {@link AlmanacEvent} to the full "Coming up" chronology entry shape (plan
 * §5 P2, §13) and wraps the result in a {@link ComingUpResponse}.
 *
 * <p>{@code AlmanacService} still owns the source fan-out, eligibility filter and cache; this class
 * is purely the enrichment pass — bits (plan D4), server-ordered facts, superlatives, thresholds, and
 * the served {@code counts}/{@code bands}; the coincidence merge (D10) is {@code CoincidenceMerger}'s.
 * Called once per cache rebuild, never per request.
 *
 * <p><b>Known types, one documented fallback.</b> The type strings are {@code EventFacts}'; an
 * unrecognised type degrades to a generic score rather than throwing, which only a hand-built test
 * fixture can ever exercise. The tide runs' entries are built by {@code TideEntryEnricher} and every other
 * type's by {@code SkyEntryEnricher}.
 */
@Component
public class ComingUpAssembler {

    private static final Logger LOG = LoggerFactory.getLogger(ComingUpAssembler.class);

    private final LocationRepository locationRepository;
    private final ComingUpScoringProperties scoringProperties;
    private final TideEntryEnricher tideEntryEnricher;
    private final SkyEntryEnricher skyEntryEnricher;
    private final CoincidenceMerger coincidenceMerger;

    /**
     * Constructs a {@code ComingUpAssembler}.
     *
     * @param locationRepository supplies the coastal roster tide-run scoring is measured against
     * @param tideRunBuilder     supplies a run's numeric peak range and representative
     * @param tideRunPeakHistory supplies the representative's own historical run-peak distribution
     * @param dailyRangeHistory  supplies the past year's daily ranges each day of a run is ranked against
     * @param tideService        supplies each representative's stored range statistics
     * @param scoringProperties  every knob the surprise model uses
     * @param moonriseMoonsetCalculator supplies a merged supermoon night's moonrise at the merged
     *                           run's representative location
     */
    public ComingUpAssembler(LocationRepository locationRepository, TideRunBuilder tideRunBuilder,
            TideRunPeakHistory tideRunPeakHistory, DailyRangeHistory dailyRangeHistory,
            TideService tideService,
            ComingUpScoringProperties scoringProperties,
            MoonriseMoonsetCalculator moonriseMoonsetCalculator) {
        this.locationRepository = locationRepository;
        this.scoringProperties = scoringProperties;
        this.tideEntryEnricher = new TideEntryEnricher(tideRunBuilder, tideRunPeakHistory, dailyRangeHistory,
                tideService, scoringProperties, LOG);
        this.skyEntryEnricher = new SkyEntryEnricher(scoringProperties);
        this.coincidenceMerger = new CoincidenceMerger(moonriseMoonsetCalculator);
    }

    /**
     * Builds the full response from the events that already cleared eligibility, with no
     * Plan-owned merge partners.
     *
     * @param builtFor       the UK civil date the feed is built for
     * @param eligibleEvents events that have not yet ended (plan D1 as amended by
     *                       coming-up-near-term-plan.md), any order
     * @return the wrapped response, entries sorted by start date then span length then type
     */
    public ComingUpResponse assemble(LocalDate builtFor, List<AlmanacEvent> eligibleEvents) {
        return assemble(builtFor, eligibleEvents, List.of());
    }

    /**
     * Builds the full response from the events that already cleared eligibility, pairing them
     * against the events Plan owns too (supermoon-tide-run-plan.md §4.7).
     *
     * <p>Production no longer passes partners (coming-up-near-term-plan.md: every event that has not
     * ended is eligible), so this path is exercised only by its own tests and is a candidate for removal.
     *
     * <p>{@code partnersOnly} events (those ending inside Plan's window) are staged but used ONLY as
     * D10 merge partners: one that pairs with an eligible event is merged into it, one that pairs
     * with nothing is dropped, and two of them never pair with each other (their union would end
     * inside Plan's window). Superlatives and thresholds are still computed over the eligible runs
     * alone.
     *
     * @param builtFor       the UK civil date the feed is built for
     * @param eligibleEvents events that have not yet ended, any order
     * @param partnersOnly   events wholly inside Plan's window, considered only as merge partners
     * @return the wrapped response, entries sorted by start date then span length then type
     */
    public ComingUpResponse assemble(LocalDate builtFor, List<AlmanacEvent> eligibleEvents,
            List<AlmanacEvent> partnersOnly) {
        Optional<List<LocationEntity>> roster = coastalRoster();
        List<LocationEntity> coastalRoster = roster.orElse(List.of());
        boolean degraded = roster.isEmpty();

        Set<String> warnedReads = new HashSet<>();
        List<StagedEntry> staged = new ArrayList<>();
        for (AlmanacEvent event : eligibleEvents) {
            staged.add(stage(builtFor, event, coastalRoster, warnedReads));
        }
        List<StagedEntry> eligibleStaged = List.copyOf(staged);
        degraded |= stagePartners(builtFor, eligibleEvents, partnersOnly, coastalRoster, warnedReads, staged);

        // Before the merge, which drops StagedEntry objects from the list.
        degraded |= staged.stream().anyMatch(s -> s.degraded);

        // Superlatives/thresholds MUST run before the merge: they compare a tide run's own range
        // against every other tide run in the window, and mergeCoincidences can fold a whole tide
        // run into a merged entry — dropping its StagedEntry object, and its range, from the list
        // entirely. Computed here, every run's range is still in the comparison set even if it is
        // about to be merged away; computed after, a later smaller run could falsely claim
        // "biggest until X" past a bigger run the reader can still see in that entry's own
        // coincidence factsLabel. Over the ELIGIBLE runs only: a Plan-owned partner is not a run
        // this feed lists.
        TideEntryEnricher.markTideSuperlativesAndThresholds(eligibleStaged);
        staged = coincidenceMerger.mergeCoincidences(staged);
        TideEntryEnricher.resolveSuperlativeDates(staged);
        // Chronological BEFORE first-of-type: partners are appended after the eligible events, so a
        // card hosted by a Plan-owned partner would otherwise be visited last and a LATER card of
        // its type would take the "say the definition once" prose.
        staged.sort(Comparator.comparing((StagedEntry s) -> s.startDate)
                .thenComparing(s -> s.endDate)
                .thenComparing(s -> s.event.type()));
        markFirstOfType(staged);
        markScoreNotes(staged);

        List<ComingUpEntry> entries = entriesOf(staged);

        ComingUpBands bands = new ComingUpBands(
                scoringProperties.getBands().getList(),
                scoringProperties.getBands().getAnnounce(),
                scoringProperties.getBands().getInterrupt());
        return new ComingUpResponse(builtFor, bands, countsOf(entries), entries, degraded);
    }

    /**
     * Stages the partners that could pair with an eligible event, adding each to {@code staged}.
     *
     * @return whether a partner failed to stage and was dropped
     */
    private boolean stagePartners(LocalDate builtFor, List<AlmanacEvent> eligibleEvents,
            List<AlmanacEvent> partnersOnly, List<LocationEntity> coastalRoster, Set<String> warnedReads,
            List<StagedEntry> staged) {
        boolean dropped = false;
        for (AlmanacEvent event : partnersOnly) {
            // Only a type that can pair is ever staged: enriching anything else would be wasted
            // work, and a failure enriching some unrelated Plan-window event must not fail the feed.
            if (!isTideRun(event.type()) && !TYPE_SUPERMOON.equals(event.type())) {
                continue;
            }
            // ...and only one that OVERLAPS an eligible event of the complementary type, the same
            // test the pairing uses: an unpaired partner is discarded anyway, so its enrichment
            // (repository reads for a tide run) is never paid for.
            if (eligibleEvents.stream().noneMatch(e -> complementary(event, e) && overlaps(event, e))) {
                continue;
            }
            try {
                StagedEntry partner = stage(builtFor, event, coastalRoster, warnedReads);
                partner.partnerOnly = true;
                staged.add(partner);
            } catch (RuntimeException e) {
                // A partner can never fail the feed: drop it, and the eligible event stays unmerged.
                dropped = true;
                LOG.warn("Coming up partner {} {}..{} could not be staged and was dropped: {}",
                        LogSanitizer.sanitize(event.type()), event.startDate(), event.endDate(),
                        LogSanitizer.sanitize(e.toString()));
            }
        }
        return dropped;
    }

    // ── Staging: one entry, before merge/superlative/threshold passes ─────────

    private StagedEntry stage(LocalDate builtFor, AlmanacEvent event, List<LocationEntity> coastalRoster,
            Set<String> warnedReads) {
        StagedEntry s = new StagedEntry();
        s.warnedReads = warnedReads;
        s.event = event;
        s.meta = event.meta();
        s.startDate = event.startDate();
        s.endDate = event.endDate();
        s.title = event.title();
        s.enteredWindow = event.startDate().minusDays(AlmanacService.DEFAULT_DAYS - 1L);
        s.id = event.type() + ":" + event.startDate() + ":" + event.endDate();
        s.action = defaultAction(event);

        switch (event.type()) {
            case TYPE_SPRING_TIDE, TYPE_KING_TIDE -> tideEntryEnricher.enrichTide(builtFor, event, coastalRoster, s);
            default -> skyEntryEnricher.enrich(event, s);
        }
        return s;
    }

    /**
     * The coastal roster tide-run scoring is measured against, degrading to an empty list on a DB
     * failure rather than propagating it.
     *
     * <p>A failed read answers empty-handed, so the build is marked degraded; an empty roster is an answer.
     *
     * <p>{@code AlmanacService.build()} isolates each {@code AlmanacSource} the same way — one
     * source failing must not blank the feed. This read sits outside that per-source protection
     * (it happens once, before any source-specific enrichment), so without its own guard a
     * transient failure confined to tide data would 500 the whole endpoint and discard every
     * successfully built ephemeris entry (meteors, eclipses, equinoxes, …) that never touches a
     * coastal location at all. An empty roster degrades gracefully on its own: every tide-run
     * enrichment already treats "no coastal locations" the same as "no derivable peak" — interim
     * scoring, no {@code tide} field, no metric — exactly {@link TideEntryEnricher#enrichTide}'s existing degrade
     * path for a representative it could not resolve.
     *
     * @return the coastal roster, or empty if it could not be fetched
     */
    private Optional<List<LocationEntity>> coastalRoster() {
        try {
            return Optional.of(locationRepository.findCoastalLocations());
        } catch (RuntimeException e) {
            LOG.warn("Coastal roster fetch failed — tide-run entries in this build will score "
                    + "without a distribution rather than the whole feed failing: {}", e.toString());
            return Optional.empty();
        }
    }

    private ComingUpAction defaultAction(AlmanacEvent event) {
        LocalDate date = event.startDate();
        return new ComingUpAction("See the plan for " + DATE_LABEL.format(date) + " →", "plan", date);
    }

    private static List<ComingUpEntry> entriesOf(List<StagedEntry> staged) {
        return staged.stream()
                .map(StagedEntry::toEntry)
                .sorted(Comparator.comparing(ComingUpEntry::startDate)
                        .thenComparing(ComingUpEntry::endDate)
                        .thenComparing(ComingUpEntry::type))
                .toList();
    }

    // ── First-of-type prose and score notes ────────────────────────────────

    private static void markFirstOfType(List<StagedEntry> staged) {
        Set<String> seen = new HashSet<>();
        for (StagedEntry s : staged) {
            // A minor meteor shower never takes first-of-type (prose and the feature card): it
            // would strip them from the first major shower in the same window.
            if (TYPE_METEOR.equals(s.event.type()) && isMinorMeteor(s.event)) {
                continue;
            }
            // Every season shares one type but has its own words, so each row keeps its sentence.
            if (TYPE_SEASON.equals(s.event.type()) || seen.add(s.event.type())) {
                s.prose = s.event.detail();
            }
        }
    }

    /**
     * One server-authored, plain-language sentence for entries at or above the announce band
     * (plan D4), naming whichever component — rarity or magnitude — carried the score. Skipped
     * for a merged entry (its {@code joinNote} explains the coincidence; the merged card carries no
     * separate score sentence), and for any entry whose own
     * {@code enrich*} method already wrote a more specific {@code scoreNote} — the lunar eclipse's
     * "first visible from here since …" sentence, derived from the catalogue rather than from
     * bits, must win over this method's generic rarity/magnitude phrasing (lunar-eclipse-plan.md
     * §2.4); a null {@code scoreNote} still falls through to the generic pass below, which is how
     * an eclipse with nothing to compare against (the catalogue's earliest entry) still gets one.
     *
     * <p>No user-facing string here shows a surprisal score (lunar-eclipse plan §2.9): the
     * rarity-carried branch reads back the mean gap in plain calendar words
     * ({@link SurpriseScore#gapWord}) rather than the bits number that produced it, and the
     * magnitude-carried branch names the entry's own figure against the "usual" one from its
     * history — falling back to a figure-free sentence only when no such history exists (a
     * bucketed cold-start magnitude names no real distribution to compare against).
     */
    private void markScoreNotes(List<StagedEntry> staged) {
        double announce = scoringProperties.getBands().getAnnounce();
        for (StagedEntry s : staged) {
            if (s.bits < announce || s.joinNote != null || s.scoreNote != null) {
                continue;
            }
            if (s.rarityBits >= s.magnitudeBits) {
                // A configured estimate (eclipses, supermoon) scores the badge but is never stated
                // to a reader as a frequency; only ephemeris-derived gaps are.
                s.scoreNote = s.rarityIsStatable
                        ? "It comes round about once " + SurpriseScore.gapWord(s.rarityBits)
                                + ", which is rare enough to flag on its own."
                        : "It is rare enough to flag on its own.";
            } else if (s.metric != null && s.magnitudeMedianLabel != null) {
                s.scoreNote = "An unusually big one — " + s.metric + " against the usual "
                        + s.magnitudeMedianLabel + ".";
            } else {
                s.scoreNote = "An unusually big one carries it, not rarity.";
            }
        }
    }

    // ── Counts ───────────────────────────────────────────────────────────

    private static ComingUpCounts countsOf(List<ComingUpEntry> entries) {
        int fixed = 0;
        int forecast = 0;
        Map<String, Integer> byFamily = new LinkedHashMap<>();
        for (ComingUpEntry entry : entries) {
            if (entry.kind() == AlmanacKind.ALMANAC) {
                fixed++;
            } else {
                forecast++;
            }
            // A merged entry counts under every distinct family it holds, so the client's family
            // filter (which finds it under each) and these chip counts agree; fixed/forecast above
            // still count it once.
            Set<String> families = new LinkedHashSet<>();
            families.add(entry.family());
            entry.coincidence().forEach(line -> families.add(line.family()));
            families.forEach(family -> byFamily.merge(family, 1, Integer::sum));
        }
        return new ComingUpCounts(fixed, forecast, byFamily);
    }
}
