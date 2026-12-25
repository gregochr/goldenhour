package com.gregochr.goldenhour.service.comingup;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.comingup.ComingUpCoincidenceLine;
import com.gregochr.goldenhour.model.comingup.ComingUpDayMark;
import com.gregochr.solarutils.MoonriseMoonset;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.DAY_LABEL;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.TYPE_KING_TIDE;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.TYPE_SPRING_TIDE;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.TYPE_SUPERMOON;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.datesOf;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.eventWaterFacts;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.nb;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.parseDate;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.peakDateOf;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.regionScopeFact;
import static com.gregochr.goldenhour.service.comingup.ComingUpAssembler.tideFacts;

/**
 * Merges the entries of the "Coming up" feed that are one event seen twice: a tide run and a
 * supermoon sharing dates (plan D10, supermoon-tide-run-plan.md). Owns the merged card's title, day
 * marks, coincidence lines and join note.
 */
final class CoincidenceMerger {

    private static final DateTimeFormatter DAY_MONTH_LABEL = DateTimeFormatter.ofPattern("EEE d MMM", Locale.UK);
    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");
    private static final ZoneId LONDON = ZoneId.of("Europe/London");
    private static final String MARK_PEAK = "peak";
    private static final String MARK_FULL_MOON = "full moon";
    private static final String SEPARATOR = " · ";
    private static final String COUNTED_AS_ONE = " Counted as one event, not two.";
    private static final String JOIN_STEM = "Same cause, two effects. The moon is closest to Earth, which both "
            + "enlarges it and stretches the tide.";

    private final MoonriseMoonsetCalculator moonriseMoonsetCalculator;

    /**
     * Constructs a {@code CoincidenceMerger}.
     *
     * @param moonriseMoonsetCalculator supplies a merged supermoon night's moonrise at the merged
     *                                  run's representative location
     */
    CoincidenceMerger(MoonriseMoonsetCalculator moonriseMoonsetCalculator) {
        this.moonriseMoonsetCalculator = moonriseMoonsetCalculator;
    }

    // ── Coincidence merge (plan D10) ────────────────────────────────────────

    static boolean isTideRun(String type) {
        return TYPE_SPRING_TIDE.equals(type) || TYPE_KING_TIDE.equals(type);
    }

    /** Whether {@code b} is the other half of a pairable coincidence with {@code a} (run ↔ supermoon). */
    static boolean complementary(AlmanacEvent a, AlmanacEvent b) {
        return (isTideRun(a.type()) && TYPE_SUPERMOON.equals(b.type()))
                || (TYPE_SUPERMOON.equals(a.type()) && isTideRun(b.type()));
    }

    static boolean overlaps(AlmanacEvent a, AlmanacEvent b) {
        return !a.endDate().isBefore(b.startDate()) && !b.endDate().isBefore(a.startDate());
    }

    /**
     * Pairs every tide run with an overlapping supermoon (D10), then merges each pair — in two
     * passes, deliberately, because pairing and emitting in one pass makes the result depend on
     * list order. {@code AlmanacService.build()} sorts entries by date, and a supermoon's span
     * commonly starts before or ends sooner than the tide run it overlaps; a single forward pass
     * that both searches for partners AND immediately emits unmatched entries would emit that
     * supermoon standalone before the later tide run ever got a chance to claim it — producing
     * both the standalone supermoon AND a second, merged copy of the same coincidence. Finding
     * every pair first, over the read-only input list, then building the output from that
     * complete pairing is the fix: which entries merge no longer depends on which one the loop
     * reaches first.
     *
     * @param staged every staged entry, any order
     * @return the same entries with each tide-run/supermoon pair collapsed to one, in the order
     *         a plain forward pass over the input would emit them (final ordering is imposed by
     *         {@code ComingUpAssembler.assemble} regardless)
     */
    List<StagedEntry> mergeCoincidences(List<StagedEntry> staged) {
        Map<Integer, Integer> tideToSupermoon = new LinkedHashMap<>();
        Set<Integer> supermoonConsumed = new HashSet<>();
        for (int i = 0; i < staged.size(); i++) {
            if (!isTideRun(staged.get(i).event.type())) {
                continue;
            }
            int partnerIndex = findSupermoonPartner(staged, i, supermoonConsumed);
            if (partnerIndex >= 0) {
                tideToSupermoon.put(i, partnerIndex);
                supermoonConsumed.add(partnerIndex);
            }
        }

        List<StagedEntry> result = new ArrayList<>();
        for (int i = 0; i < staged.size(); i++) {
            if (supermoonConsumed.contains(i)) {
                continue;
            }
            Integer partnerIndex = tideToSupermoon.get(i);
            if (partnerIndex != null) {
                result.add(mergeEntries(staged.get(i), staged.get(partnerIndex)));
            } else if (!staged.get(i).partnerOnly) {
                // A Plan-owned event that paired with nothing is not this feed's to list.
                result.add(staged.get(i));
            }
        }
        return result;
    }

    private static int findSupermoonPartner(List<StagedEntry> staged, int i, Set<Integer> consumed) {
        for (int j = 0; j < staged.size(); j++) {
            if (j == i || consumed.contains(j)) {
                continue;
            }
            StagedEntry candidate = staged.get(j);
            // Two Plan-owned events never pair: their union would end inside Plan's window.
            if (staged.get(i).partnerOnly && candidate.partnerOnly) {
                continue;
            }
            if (TYPE_SUPERMOON.equals(candidate.event.type()) && overlaps(staged.get(i).event,
                    candidate.event)) {
                return j;
            }
        }
        return -1;
    }

    /**
     * Merges a tide run and a supermoon sharing dates into one entry (supermoon-tide-run-plan.md
     * R1–R10): the bits winner still decides the SCORE ({@code bits = max}, {@code interim} and
     * {@code enteredWindow} from the winner), but the SHAPE follows the span — the union of both
     * topics' dates, hosted by the topic with the longest span (a tie goes to the winner). The host
     * supplies type, family, facts, action and the rest; each topic keeps its own dated coincidence
     * line and its own marked days.
     */
    private StagedEntry mergeEntries(StagedEntry tide, StagedEntry supermoon) {
        StagedEntry winner = tide.bits >= supermoon.bits ? tide : supermoon;
        StagedEntry host = hostOf(tide, supermoon, winner);
        StagedEntry other = host == tide ? supermoon : tide;

        double bits = Math.max(tide.bits, supermoon.bits);
        boolean interim = winner.interim;
        LocalDate enteredWindow = winner.enteredWindow;

        host.startDate = tide.startDate.isBefore(supermoon.startDate) ? tide.startDate : supermoon.startDate;
        host.endDate = tide.endDate.isAfter(supermoon.endDate) ? tide.endDate : supermoon.endDate;
        host.id = host.event.type() + ":" + host.startDate + ":" + host.endDate;
        host.title = mergedTitle(host.event.title(), other.event.title());
        host.bits = bits;
        host.interim = interim;
        host.enteredWindow = enteredWindow;
        host.partnerOnly = false;
        other.mergedInto = host;

        host.coincidence = new ArrayList<>(List.of(
                coincidenceLine(host, tide.representative),
                coincidenceLine(other, tide.representative)));
        host.joinNote = perigeeJoinNote(supermoon, tide);

        List<ComingUpDayMark> marks = new ArrayList<>(dayMarksOf(host));
        marks.addAll(dayMarksOf(other));
        marks.sort(Comparator.comparing(ComingUpDayMark::date));
        host.dayMarks = marks;
        host.dayRanges = tide.dayRanges;
        host.rangeAverageMetres = tide.rangeAverageMetres;
        host.threshold = tide.threshold;

        // Facts by construction, never by text surgery: both event rows carry their own date, and a
        // hosting supermoon drops the "peaks" fact (the join note and its mark say it better).
        if (host == tide) {
            host.facts = tideFacts(host.event);
        } else {
            host.facts = new ArrayList<>();
            regionScopeFact(host.event).ifPresent(host.facts::add);
            // The run's high-water rows still ride the merged card, read from the TIDE topic's own
            // event (never the host's); the range-style and "peaks" facts stay dropped.
            host.facts.addAll(eventWaterFacts(tide.event));
        }
        return host;
    }

    /** R2: the longest span hosts; a tie goes to the bits winner (which, on a bits tie, is the run). */
    private static StagedEntry hostOf(StagedEntry tide, StagedEntry supermoon, StagedEntry winner) {
        long tideDays = java.time.temporal.ChronoUnit.DAYS.between(tide.startDate, tide.endDate);
        long moonDays = java.time.temporal.ChronoUnit.DAYS.between(supermoon.startDate, supermoon.endDate);
        if (tideDays == moonDays) {
            return winner;
        }
        return tideDays > moonDays ? tide : supermoon;
    }

    /**
     * Joins the host and partner titles as "host, on a partner". A blank partner leaves the host title
     * alone (no dangling "on a"); a blank host with a partner falls back to the partner title.
     */
    private static String mergedTitle(String hostTitle, String partnerTitle) {
        boolean hostBlank = hostTitle == null || hostTitle.isBlank();
        if (partnerTitle == null || partnerTitle.isBlank()) {
            return hostTitle;
        }
        return hostBlank ? partnerTitle : hostTitle + ", on a " + lowerFirst(partnerTitle);
    }

    private static String lowerFirst(String title) {
        return title.isEmpty() ? title : Character.toLowerCase(title.charAt(0)) + title.substring(1);
    }

    private ComingUpCoincidenceLine coincidenceLine(StagedEntry topic, LocationEntity runRepresentative) {
        return new ComingUpCoincidenceLine(topic.family, topic.event.title(),
                coincidenceFacts(topic, runRepresentative, true), topic.event.type(),
                coincidenceFacts(topic, runRepresentative, false));
    }

    // ── Per-type vocabulary: day marks, coincidence facts, join note (plan §2.2) ───────────

    /** The days a topic marks on a merged card: a run's true peak, a supermoon's every night. */
    private static List<ComingUpDayMark> dayMarksOf(StagedEntry topic) {
        List<ComingUpDayMark> marks = new ArrayList<>();
        if (TYPE_SUPERMOON.equals(topic.event.type())) {
            for (LocalDate night : datesOf(topic.event)) {
                marks.add(new ComingUpDayMark(night, MARK_FULL_MOON, topic.family));
            }
        } else {
            LocalDate peak = parseDate(topic.event.meta().get("peakDate"));
            if (peak != null) {
                marks.add(new ComingUpDayMark(peak, MARK_PEAK, topic.family));
            }
        }
        return marks;
    }

    /**
     * One topic's coincidence-line facts, as a plain string. A tide run reads its own span, true peak
     * day, range and (only when the alignment is on the peak day) the alignment clock; a supermoon
     * reads its span and the moonrise at the merged run's representative. {@code withLightClock} false
     * builds the Lite label: the same string without the alignment clock, the only clause that
     * states where high water falls against the light (tide-light-pro-plan.md §3 B2).
     */
    private String coincidenceFacts(StagedEntry topic, LocationEntity runRepresentative,
            boolean withLightClock) {
        String span = spanLabel(topic.event.startDate(), topic.event.endDate());
        if (TYPE_SUPERMOON.equals(topic.event.type())) {
            return span + moonriseClause(topic, runRepresentative);
        }
        Map<String, String> meta = topic.event.meta();
        LocalDate truePeak = parseDate(meta.get("peakDate"));
        if (truePeak != null) {
            StringBuilder label = new StringBuilder(span).append(SEPARATOR)
                    .append(nb("biggest " + DAY_LABEL.format(truePeak)));
            String rank = peakRankLabel(topic);
            if (rank != null) {
                label.append(SEPARATOR).append(nb(rank));
            } else if (topic.metric != null) {
                label.append(SEPARATOR).append(nb(topic.metric));
            }
            String clock = withLightClock ? peakDayAlignedClock(meta, truePeak) : null;
            if (clock != null) {
                label.append(SEPARATOR).append(nb(clock));
            }
            return label.toString();
        }
        LocalDate figuresFrom = parseDate(meta.get("figuresFrom"));
        if (figuresFrom != null && topic.metric != null) {
            return span + SEPARATOR + nb(topic.metric + " on " + DAY_LABEL.format(figuresFrom));
        }
        return span;
    }

    /**
     * {@code top 2% of the year} for a run's true-peak day, from the run's own served day ranges; null
     * when the peak day carries no percentile (thin year sample, no bars).
     */
    private static String peakRankLabel(StagedEntry tide) {
        return tide.dayRanges.stream()
                .filter(d -> d.peak() && d.rangePercentile() != null)
                .map(d -> "top " + d.rangePercentile() + "% of the year")
                .findFirst().orElse(null);
    }

    /**
     * {@code HW 15:48} — the high water of an ALIGNED event row dated on the run's true peak (sunset
     * first, then sunrise), or null. The same pick the card's rows state, so one card never gives two
     * answers.
     */
    private static String peakDayAlignedClock(Map<String, String> meta, LocalDate truePeak) {
        for (String key : List.of("sunsetHw", "sunriseHw")) {
            if ("true".equals(meta.get(key + "Aligned")) && meta.get(key) != null
                    && truePeak.equals(parseDate(meta.get(key + "Date")))) {
                return "HW " + meta.get(key);
            }
        }
        return null;
    }

    private String moonriseClause(StagedEntry supermoon, LocationEntity representative) {
        if (representative == null) {
            return "";
        }
        LocalDate night = peakDateOf(supermoon.event);
        MoonriseMoonset moonriseMoonset = moonriseMoonsetCalculator.calculate(
                night, representative.getLat(), representative.getLon(), LONDON);
        // Formatted from the instant, never from the returned zone: the same rule the hot topic's
        // own moonrise fact follows.
        return moonriseMoonset.moonrise()
                .map(rise -> rise.withZoneSameInstant(LONDON).toLocalTime().format(HH_MM))
                .map(time -> SEPARATOR + nb("moonrise " + time + (supermoon.event.startDate()
                        .equals(supermoon.event.endDate()) ? "" : " on the " + ordinal(night.getDayOfMonth()))))
                .orElse("");
    }

    /** {@code Mon 26 Oct}, {@code Sun 25 – Fri 30 Oct}, {@code Fri 30 Oct – Tue 3 Nov}; non-breaking per part. */
    static String spanLabel(LocalDate start, LocalDate end) {
        if (start.equals(end)) {
            return nb(DAY_MONTH_LABEL.format(start));
        }
        if (start.getMonth() == end.getMonth() && start.getYear() == end.getYear()) {
            return nb(DAY_LABEL.format(start)) + " – " + nb(DAY_MONTH_LABEL.format(end));
        }
        return nb(DAY_MONTH_LABEL.format(start)) + " – " + nb(DAY_MONTH_LABEL.format(end));
    }

    /** {@code 1st 2nd 3rd 4th … 11th 12th 13th … 21st 22nd 23rd … 31st}. */
    static String ordinal(int day) {
        int lastTwo = day % 100;
        if (lastTwo >= 11 && lastTwo <= 13) {
            return day + "th";
        }
        return day + switch (day % 10) {
            case 1 -> "st";
            case 2 -> "nd";
            case 3 -> "rd";
            default -> "th";
        };
    }

    /**
     * The merged card's join note (R7): the shared cause, then each topic's own date(s) — same-day
     * wording when the peak lands on a full-moon night, a relative offset from the nearest night
     * otherwise, nothing about the peak when the run has no true peak. No month name, no bits.
     */
    private static String perigeeJoinNote(StagedEntry supermoon, StagedEntry tide) {
        LocalDate peak = parseDate(tide.event.meta().get("peakDate"));
        if (peak == null) {
            return JOIN_STEM + COUNTED_AS_ONE;
        }
        List<LocalDate> nights = datesOf(supermoon.event);
        if (nights.contains(peak)) {
            return JOIN_STEM + " The moon is full and the tide peaks on the same day, the "
                    + ordinal(peak.getDayOfMonth()) + "." + COUNTED_AS_ONE;
        }
        LocalDate nearest = nights.getFirst();
        for (LocalDate night : nights) {
            if (Math.abs(java.time.temporal.ChronoUnit.DAYS.between(night, peak))
                    < Math.abs(java.time.temporal.ChronoUnit.DAYS.between(nearest, peak))) {
                nearest = night;
            }
        }
        long gap = java.time.temporal.ChronoUnit.DAYS.between(nearest, peak);
        long days = Math.abs(gap);
        String relative = (days == 1 ? "a day" : days + " days") + (gap > 0 ? " later" : " earlier");
        return JOIN_STEM + " The moon is full on the " + nightsList(nights) + " and the tide peaks "
                + relative + ", on the " + ordinal(peak.getDayOfMonth()) + "." + COUNTED_AS_ONE;
    }

    /** {@code 26th} / {@code 24th and 25th} / {@code 23rd, 24th and 25th}. */
    private static String nightsList(List<LocalDate> nights) {
        List<String> words = nights.stream().map(d -> ordinal(d.getDayOfMonth())).toList();
        if (words.size() == 1) {
            return words.getFirst();
        }
        return String.join(", ", words.subList(0, words.size() - 1)) + " and " + words.getLast();
    }
}
