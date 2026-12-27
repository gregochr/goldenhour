package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.service.ask.AskLocationNames;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskTools.WarningInfo;
import com.gregochr.goldenhour.service.ask.AskTools.WarningsInfo;
import com.gregochr.goldenhour.service.comingup.ComingUpWarningMerger;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.AskTools.MAX_WARNINGS;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_WARNING_EXPECT_LINES;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_WARNING_PLACES;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_WARNING_TEXT;
import static com.gregochr.goldenhour.service.ask.AskTools.WARNING_SOURCE;
import static com.gregochr.goldenhour.service.ask.AskTools.WARNING_STALE_NOTE;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.cap;

/**
 * Builds the Met Office warnings block that rides the first tool result of a typed conversation: the
 * warnings covering a place the question is about, most severe first. Stateless; the memo lives in
 * {@link AskToolContext}.
 */
final class WarningFactsBuilder {

    private WarningFactsBuilder() {
    }

    private static final ZoneId LONDON = ZoneId.of("Europe/London");
    private static final DateTimeFormatter WARNING_TIME =
            DateTimeFormatter.ofPattern("EEE d MMM HH:mm", Locale.ENGLISH);

    static WarningsInfo build(AskToolContext ctx) {
        AskSnapshot.Warnings served = ctx.snapshot.warnings();
        if (!ctx.user.hasUser() || !served.enabled() || served.items().isEmpty()) {
            return null;
        }
        Set<Long> inScope = ctx.scope.isEverywhere() ? null : scopeLocationIds(ctx);
        List<AskSnapshot.Warning> relevant = served.items().stream()
                .filter(w -> inScope == null || w.locationIds().stream().anyMatch(inScope::contains)).toList();
        if (relevant.isEmpty()) {
            return null;
        }
        Map<Long, AskLocationNames.Place> names = ctx.places.byId();
        List<WarningInfo> shown = relevant.stream().limit(MAX_WARNINGS)
                .map(w -> warningInfo(w, inScope, names)).toList();
        return new WarningsInfo(WARNING_SOURCE, served.stale(),
                served.stale() ? WARNING_STALE_NOTE : null, shown,
                relevant.size() > MAX_WARNINGS ? relevant.size() - MAX_WARNINGS : null);
    }

    /** The ids of the places the question's scope holds, read from the windows and the nights. */
    private static Set<Long> scopeLocationIds(AskToolContext ctx) {
        Set<Long> ids = new HashSet<>();
        for (AskSnapshot.Window window : ctx.snapshot.windows()) {
            for (AskSnapshot.Region region : window.regions()) {
                if (ctx.scope.contains(region.name())) {
                    region.slots().stream().map(AskSnapshot.Slot::locationId).filter(Objects::nonNull)
                            .forEach(ids::add);
                }
            }
        }
        for (AskSnapshot.Night night : ctx.snapshot.nights().nights()) {
            night.spots().stream().filter(s -> ctx.scope.contains(s.regionName()))
                    .forEach(s -> ids.add(s.locationId()));
        }
        return ids;
    }

    private static WarningInfo warningInfo(AskSnapshot.Warning w, Set<Long> inScope,
            Map<Long, AskLocationNames.Place> names) {
        List<String> covered = w.locationIds().stream()
                .filter(id -> inScope == null || inScope.contains(id))
                .map(names::get).filter(Objects::nonNull).map(AskLocationNames.Place::name)
                .sorted(String.CASE_INSENSITIVE_ORDER).toList();
        List<String> expect = w.whatToExpect().stream().filter(l -> l != null && !l.isBlank())
                .limit(MAX_WARNING_EXPECT_LINES).map(l -> cap(l.strip(), MAX_WARNING_TEXT)).toList();
        return new WarningInfo(w.id(), ComingUpWarningMerger.phrase(w.level(), w.types()),
                w.updated() ? Boolean.TRUE : null, warningTime(w.validFrom()), warningTime(w.validTo()),
                w.headline() == null ? null : cap(w.headline().strip(), MAX_WARNING_TEXT),
                expect.isEmpty() ? null : expect, covered.stream().limit(MAX_WARNING_PLACES).toList(),
                covered.size() > MAX_WARNING_PLACES ? covered.size() : null);
    }

    /** A warning's instant as a UK clock time with its day ("Thu 19 Nov 06:00"), BST and GMT alike. */
    private static String warningTime(Instant instant) {
        return instant == null ? null : WARNING_TIME.format(instant.atZone(LONDON));
    }
}
