package com.gregochr.goldenhour.service.comingup;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.comingup.ComingUpAction;
import com.gregochr.goldenhour.model.comingup.ComingUpCoincidenceLine;
import com.gregochr.goldenhour.model.comingup.ComingUpDayMark;
import com.gregochr.goldenhour.model.comingup.ComingUpDayRange;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpFact;
import com.gregochr.goldenhour.model.comingup.ComingUpTide;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Mutable working state for one entry, converted to an immutable {@link ComingUpEntry} once
 * every pass has run. Package-private so tests can inspect intermediate scoring. */
final class StagedEntry {
    AlmanacEvent event;
    /** {@code event.meta()} with every key promoted to a typed field or fact removed (plan
     * §5: "drop the promoted keys from meta in the same commit") — starts as a straight copy
     * and each {@code enrich*} method strips its own promotions. */
    Map<String, String> meta;
    LocalDate enteredWindow;
    String id;
    String family;
    String superlative;
    String metric;
    String prose;
    List<ComingUpFact> facts = new ArrayList<>();
    String threshold;
    String scoreNote;
    ComingUpAction action;
    double rarityBits;
    /** False when the rarity figure is a configured estimate, so no sentence may state it. */
    boolean rarityIsStatable = true;
    double magnitudeBits;
    double bits;
    ComingUpTide tide;
    List<ComingUpCoincidenceLine> coincidence = new ArrayList<>();
    String joinNote;
    /** {@link Double#NaN} unless this is a tide-run entry with a derivable peak range. */
    double tideRangeMetres = Double.NaN;
    /** The magnitude component's own "usual" figure (e.g. {@code "2.5 m"}), set only when the
     * magnitude was computed from a mature (non-cold-start) history — never a bucketed
     * reference, which names no real distribution to compare against. Read by {@code
     * ComingUpAssembler.markScoreNotes} to name what "unusually big" is being measured against. */
    String magnitudeMedianLabel;
    /** True only where magnitude was bucketed (cold start) or entirely unmeasurable — never a
     * blanket default. A non-tide type's magnitude default (1.0, the median) is "by definition
     * typical" (plan D4), not a provisional estimate, so it is NOT interim; only the tide
     * branches that fail to reach a mature (≥60-observation) empirical distribution set this
     * true. Defaults false so every other {@code enrich*} method's entries are eligible for a
     * badge, per D4's "never badge from a bucketed magnitude" — narrowly, not universally. */
    boolean interim;
    /** First day of the entry's span — the event's own until a merge widens it to the union. */
    LocalDate startDate;
    /** Last day of the entry's span — the event's own until a merge widens it to the union. */
    LocalDate endDate;
    /** The entry's title — the event's own until a merge composes the host's with the other's. */
    String title;
    /** True when a read failed while this entry was staged, so it says less than the data supports. */
    boolean degraded;
    /** The kinds of read this build has already warned about; one set shared by all its entries. */
    Set<String> warnedReads;
    /** Days a merged entry marks per topic; empty until a merge, and served only then. */
    List<ComingUpDayMark> dayMarks = List.of();
    /** A tide run's per-day ranges; the run's own on a merged entry, whichever topic hosts. */
    List<ComingUpDayRange> dayRanges = List.of();
    /** The past year's mean daily range (1 dp) the bars' dashed line and {@code tide.delta} share; null
     * unless the run has {@code dayRanges} and the year sample was sufficient. */
    Double rangeAverageMetres;
    /** The location a tide run's range, bars and a merged supermoon's moonrise are measured at;
     * null for any other type, or when no peak range could be derived. */
    LocationEntity representative;
    /** True for an event staged only as a merge partner (supermoon-tide-run-plan.md §4.7; no longer
     * passed by production, see coming-up-near-term-plan.md); dropped unless a merge consumes it. */
    boolean partnerOnly;
    /** The later, bigger run a "biggest until" superlative names — resolved to a date only after
     * the merge, from that run's final card (see {@code TideEntryEnricher.resolveSuperlativeDates}). */
    StagedEntry superlativeUntil;
    /** The StagedEntry that now carries this one's card after a merge; null when it was not merged. */
    StagedEntry mergedInto;

    ComingUpEntry toEntry() {
        return new ComingUpEntry(startDate, endDate, event.kind(), event.type(),
                title, event.detail(), meta, event.regions(), enteredWindow,
                id, family, superlative, metric, prose, facts, threshold, scoreNote,
                action, round1(bits), interim, tide, coincidence, joinNote, dayMarks, dayRanges,
                rangeAverageMetres);
    }

    private static double round1(double value) {
        return Math.round(value * 10.0) / 10.0;
    }
}
