package com.gregochr.goldenhour.service.comingup;

import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.comingup.ComingUpAction;
import com.gregochr.goldenhour.model.comingup.ComingUpFact;
import com.gregochr.goldenhour.service.MeteorMoonGate;
import com.gregochr.goldenhour.service.SeasonAlmanacSource;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static com.gregochr.goldenhour.service.comingup.EventFacts.DATE_LABEL;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_ECLIPSE;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_EQUINOX;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_LUNAR_ECLIPSE;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_METEOR;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_NLC_SEASON;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_SEASON;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_SOLSTICE;
import static com.gregochr.goldenhour.service.comingup.EventFacts.TYPE_SUPERMOON;
import static com.gregochr.goldenhour.service.comingup.EventFacts.isMinorMeteor;
import static com.gregochr.goldenhour.service.comingup.EventFacts.peakDateOf;
import static com.gregochr.goldenhour.service.comingup.EventFacts.regionScopeFact;
import static com.gregochr.goldenhour.service.comingup.EventFacts.withoutKeys;

/**
 * The sky half of the "Coming up" feed: grows the {@link StagedEntry} of a meteor shower, supermoon,
 * solar turning point, noctilucent cloud season, eclipse or season with its score, figures and fact rows.
 * Built and called by {@link ComingUpAssembler}. It reads only the event and the scoring properties.
 */
final class SkyEntryEnricher {

    /** The served moon figure, {@code "14%"}. */
    private static final Pattern PERCENT_FIGURE = Pattern.compile("(\\d{1,3})%");

    private final ComingUpScoringProperties scoringProperties;

    /**
     * Constructs a {@code SkyEntryEnricher}.
     *
     * @param scoringProperties every knob the surprise model uses
     */
    SkyEntryEnricher(ComingUpScoringProperties scoringProperties) {
        this.scoringProperties = scoringProperties;
    }

    /**
     * Enriches the entry of an event that is not a tide run. An unrecognised type gets a generic score.
     *
     * @param event the source event
     * @param s     its staged entry
     */
    void enrich(AlmanacEvent event, StagedEntry s) {
        switch (event.type()) {
            case TYPE_METEOR -> enrichMeteor(event, s);
            case TYPE_SUPERMOON -> enrichSupermoon(event, s);
            case TYPE_EQUINOX, TYPE_SOLSTICE -> enrichSolar(event, s);
            case TYPE_NLC_SEASON -> enrichNlcSeason(event, s);
            case TYPE_ECLIPSE -> enrichEclipse(event, s);
            case TYPE_LUNAR_ECLIPSE -> enrichLunarEclipse(event, s);
            case TYPE_SEASON -> enrichSeason(event, s);
            default -> enrichUnknown(event, s);
        }
    }

    // ── Per-type enrichment ─────────────────────────────────────────────────

    private void enrichMeteor(AlmanacEvent event, StagedEntry s) {
        s.family = "night-sky";
        boolean minor = isMinorMeteor(event);
        ComingUpScoringProperties.Rarity rarity = scoringProperties.getRarity();
        s.rarityBits = SurpriseScore.rarity(minor
                ? rarity.getMinorMeteorShowerMeanGapDays()
                : rarity.getMeteorShowerMeanGapDays());
        if (minor) {
            s.rarityIsStatable = false;
        }
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;

        String rate = event.meta().get("ukRate") != null
                ? event.meta().get("ukRate") : event.meta().get("zhr");
        s.metric = rate == null ? null : "~" + rate + "/hr";
        s.facts = meteorFacts(event);
        s.action = new ComingUpAction(
                "Show dark-sky spots for " + DATE_LABEL.format(event.startDate()) + " →",
                "dark-sky-spots", event.startDate());
        // zhr → metric; radiant/bestHours/moonIllumination/washedOut → facts (verbatim).
        // ukRate → metric; lowRadiant → fact; minor → rarity and first-of-type.
        s.meta = withoutKeys(event.meta(), "zhr", "radiant", "bestHours", "moonIllumination",
                "washedOut", "ukRate", "lowRadiant", "minor");
    }

    private void enrichSupermoon(AlmanacEvent event, StagedEntry s) {
        s.rarityIsStatable = false;
        s.family = "sun-moon";
        s.rarityBits = SurpriseScore.rarity(scoringProperties.getRarity().getSupermoonMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;

        LocalDate peak = peakDateOf(event);
        s.facts = new ArrayList<>(List.of(new ComingUpFact(List.of(
                new ComingUpFact.Segment("peaks ", "base"),
                new ComingUpFact.Segment(DATE_LABEL.format(peak), "strong")))));
        regionScopeFact(event).ifPresent(s.facts::add);
        s.action = new ComingUpAction(
                "Show dark-sky spots for " + DATE_LABEL.format(peak) + " →", "dark-sky-spots", peak);
        // peakDate → facts + action.date.
        s.meta = withoutKeys(event.meta(), "peakDate");
    }

    private void enrichSolar(AlmanacEvent event, StagedEntry s) {
        s.family = "sun-moon";
        s.rarityBits =
                SurpriseScore.rarity(scoringProperties.getRarity().getSolarTurningPointMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;

        LocalDate peak = peakDateOf(event);
        s.facts = new ArrayList<>(List.of(new ComingUpFact(List.of(
                new ComingUpFact.Segment("falls ", "base"),
                new ComingUpFact.Segment(DATE_LABEL.format(peak), "strong")))));
        regionScopeFact(event).ifPresent(s.facts::add);
        s.action = new ComingUpAction(
                "See the plan for " + DATE_LABEL.format(peak) + " →", "plan", peak);
        // peakDate → facts + action.date.
        s.meta = withoutKeys(event.meta(), "peakDate");
    }

    private void enrichNlcSeason(AlmanacEvent event, StagedEntry s) {
        s.family = "night-sky";
        s.rarityBits = SurpriseScore.rarity(scoringProperties.getRarity().getNlcSeasonMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;

        s.facts = new ArrayList<>();
        if ("true".equals(event.meta().get("startsBeforeWindow"))) {
            s.facts.add(new ComingUpFact(List.of(
                    new ComingUpFact.Segment("already running", "base"))));
        }
        if ("true".equals(event.meta().get("endsAfterWindow"))) {
            s.facts.add(new ComingUpFact(List.of(
                    new ComingUpFact.Segment("continues past this window", "base"))));
        }
        regionScopeFact(event).ifPresent(s.facts::add);
        s.action = new ComingUpAction(
                "Show dark-sky spots for " + DATE_LABEL.format(event.startDate()) + " →",
                "dark-sky-spots", event.startDate());
        // startsBeforeWindow/endsAfterWindow → facts.
        s.meta = withoutKeys(event.meta(), "startsBeforeWindow", "endsAfterWindow");
    }

    private void enrichEclipse(AlmanacEvent event, StagedEntry s) {
        s.rarityIsStatable = false;
        s.family = "eclipse";
        s.rarityBits = SurpriseScore.rarity(scoringProperties.getRarity().getEclipseMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;

        Map<String, String> meta = event.meta();
        String coverage = meta.get("coverage");
        s.metric = coverage == null ? null : coverage.replace(" covered", "");
        s.facts = eclipseFacts(meta);
        s.action = new ComingUpAction(
                "See the plan for " + DATE_LABEL.format(event.startDate()) + " →",
                "plan", event.startDate());
        // coverage → metric + facts; maximum/rarity/location → facts (verbatim).
        s.meta = withoutKeys(meta, "coverage", "maximum", "rarity", "location");
    }

    private void enrichLunarEclipse(AlmanacEvent event, StagedEntry s) {
        s.rarityIsStatable = false;
        s.family = "eclipse";
        s.rarityBits = SurpriseScore.rarity(scoringProperties.getRarity().getLunarEclipseMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;

        Map<String, String> meta = event.meta();
        String magnitude = meta.get("magnitude");
        s.metric = magnitude == null ? null : magnitude.replace(" in shadow", "");
        // "shadow" reads "… → sets HH:mm" only when the representative sets while still eclipsed
        // (LunarEclipseAlmanacSource#shadowLine) — a lookup on the already-composed string rather
        // than a second reduction of the eclipse's geometry, which this class has no access to.
        String shadow = meta.get("shadow");
        s.superlative = shadow != null && shadow.contains("sets ") ? "sets in shadow" : null;
        s.facts = lunarEclipseFacts(meta);
        // Server-authored ahead of markScoreNotes' generic pass, and takes precedence over it (see
        // that method's own guard) — "since" is a catalogue fact with no bits-derived phrasing to
        // improve on, and null only for the catalogue's very first entry, which has nothing earlier
        // to point to (LunarEclipseAlmanacSource#sinceLine).
        String since = meta.get("since");
        s.scoreNote = since == null ? null : "The first visible from here since " + since + ".";
        s.action = new ComingUpAction(
                "See the plan for " + DATE_LABEL.format(event.startDate()) + " →",
                "plan", event.startDate());
        // magnitude → metric + facts; maximum/shadow/next/location → facts (verbatim); since →
        // scoreNote. seen is deliberately NOT dropped: no fact row consumes it (plan §2.4 names
        // only three fact rows), so it stays as a passthrough figure on the served meta map.
        s.meta = withoutKeys(meta, "magnitude", "maximum", "shadow", "next", "since", "location");
    }

    /**
     * A season, whichever it is: its own family, a score below the announce edge so it never raises the NEW badge,
     * and no door. The season's code goes into the id, since two seasons may share their dates.
     */
    private void enrichSeason(AlmanacEvent event, StagedEntry s) {
        s.rarityIsStatable = false;
        s.family = "season";
        s.rarityBits = SurpriseScore.rarity(scoringProperties.getRarity().getSeasonMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;
        s.id = event.type() + ":" + event.meta().get(SeasonAlmanacSource.META_CODE) + ":" + event.startDate()
                + ":" + event.endDate();
        s.action = null;
    }

    /**
     * Unreachable in production — the real {@code AlmanacSource} types are matched explicitly
     * by the two switches. Exists only so a type this class does not recognise degrades to a plausible score
     * rather than throwing.
     */
    private void enrichUnknown(AlmanacEvent event, StagedEntry s) {
        s.family = "night-sky";
        s.rarityBits =
                SurpriseScore.rarity(scoringProperties.getRarity().getSolarTurningPointMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        s.bits = s.rarityBits + s.magnitudeBits;
        s.facts = new ArrayList<>();
        regionScopeFact(event).ifPresent(s.facts::add);
    }

    // ── Fact-row builders ───────────────────────────────────────────────────

    private static List<ComingUpFact> meteorFacts(AlmanacEvent event) {
        Map<String, String> meta = event.meta();
        List<ComingUpFact> facts = new ArrayList<>();

        List<ComingUpFact.Segment> segs = new ArrayList<>();
        if (meta.get("radiant") != null) {
            segs.add(new ComingUpFact.Segment("radiates from the ", "base"));
            segs.add(new ComingUpFact.Segment(meta.get("radiant"), "strong"));
        }
        if (meta.get("bestHours") != null) {
            if (!segs.isEmpty()) {
                segs.add(new ComingUpFact.Segment(" · ", "base"));
            }
            segs.add(new ComingUpFact.Segment("best " + meta.get("bestHours"), "base"));
        }
        if (!segs.isEmpty()) {
            facts.add(new ComingUpFact(segs));
        }
        moonFact(meta).ifPresent(facts::add);
        if ("true".equals(meta.get("lowRadiant")) && meta.get("zhr") != null) {
            facts.add(new ComingUpFact(List.of(new ComingUpFact.Segment(
                    "radiant low from the UK — catalogue rate ~" + meta.get("zhr") + "/hr", "accent"))));
        }
        regionScopeFact(event).ifPresent(facts::add);
        return facts;
    }

    /**
     * The moon line of a meteor entry, from the served mean illumination over the best hours: the washed-out
     * caveat, else the figure, marked "dark enough" under {@link MeteorMoonGate#DARK_MOON_PCT}. Empty when the
     * shower is not washed out and there is no readable figure, so none is ever invented.
     */
    private static Optional<ComingUpFact> moonFact(Map<String, String> meta) {
        String illumination = meta.get("moonIllumination");
        boolean hasFigure = illumination != null && !illumination.isBlank();
        if ("true".equals(meta.get("washedOut"))) {
            String moon = hasFigure ? "moon " + illumination + " lit" : "bright moon";
            return Optional.of(new ComingUpFact(List.of(new ComingUpFact.Segment(
                    moon + " — washes out all but the brightest", "accent"))));
        }
        Matcher percent = PERCENT_FIGURE.matcher(hasFigure ? illumination : "");
        if (!percent.matches()) {
            return Optional.empty();
        }
        String dark = Integer.parseInt(percent.group(1)) < MeteorMoonGate.DARK_MOON_PCT ? " — dark enough" : "";
        return Optional.of(new ComingUpFact(List.of(new ComingUpFact.Segment(
                "moon " + illumination + " lit" + dark, "base"))));
    }

    private static List<ComingUpFact> eclipseFacts(Map<String, String> meta) {
        List<ComingUpFact> facts = new ArrayList<>();
        List<ComingUpFact.Segment> segs = new ArrayList<>();
        if (meta.get("coverage") != null) {
            segs.add(new ComingUpFact.Segment(meta.get("coverage"), "strong"));
        }
        if (meta.get("maximum") != null) {
            if (!segs.isEmpty()) {
                segs.add(new ComingUpFact.Segment(" · ", "base"));
            }
            segs.add(new ComingUpFact.Segment("maximum " + meta.get("maximum"), "base"));
        }
        if (!segs.isEmpty()) {
            facts.add(new ComingUpFact(segs));
        }
        if (meta.get("rarity") != null) {
            facts.add(new ComingUpFact(List.of(new ComingUpFact.Segment(meta.get("rarity"), "accent"))));
        }
        if (meta.get("location") != null) {
            facts.add(new ComingUpFact(List.of(
                    new ComingUpFact.Segment("figures for ", "base"),
                    new ComingUpFact.Segment(meta.get("location"), "strong"))));
        }
        return facts;
    }

    private static List<ComingUpFact> lunarEclipseFacts(Map<String, String> meta) {
        List<ComingUpFact> facts = new ArrayList<>();
        List<ComingUpFact.Segment> segs = new ArrayList<>();
        if (meta.get("magnitude") != null) {
            segs.add(new ComingUpFact.Segment(meta.get("magnitude"), "strong"));
        }
        if (meta.get("maximum") != null) {
            if (!segs.isEmpty()) {
                segs.add(new ComingUpFact.Segment(" · ", "base"));
            }
            segs.add(new ComingUpFact.Segment("maximum " + meta.get("maximum"), "base"));
        }
        if (!segs.isEmpty()) {
            facts.add(new ComingUpFact(segs));
        }
        if (meta.get("shadow") != null) {
            facts.add(new ComingUpFact(List.of(new ComingUpFact.Segment(meta.get("shadow"), "base"))));
        }
        if (meta.get("next") != null) {
            facts.add(new ComingUpFact(List.of(new ComingUpFact.Segment(meta.get("next"), "accent"))));
        }
        if (meta.get("location") != null) {
            facts.add(new ComingUpFact(List.of(
                    new ComingUpFact.Segment("figures for ", "base"),
                    new ComingUpFact.Segment(meta.get("location"), "strong"))));
        }
        return facts;
    }
}
