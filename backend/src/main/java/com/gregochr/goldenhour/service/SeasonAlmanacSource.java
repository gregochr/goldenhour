package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.SeasonDto;
import com.gregochr.goldenhour.model.SeasonWindow;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * One "Coming up" row per season window, for every season readers are served (docs/engineering/place-highlights-plan.md
 * S4). It reads {@link SeasonCalendar} and nothing else, and treats every season alike: the name, icon and words are
 * the season's own, so a new season needs no code.
 *
 * <p>The span is the season's true one, never clipped to the feed, with this year's report applied by the calendar.
 * Nothing claims a season is out without a report: without one the words say when it is usually at its best.
 */
@Component
public class SeasonAlmanacSource implements AlmanacSource {

    /** The one wire type every season shares. */
    public static final String TYPE = "season";

    /** Meta key carrying the season's code. */
    public static final String META_CODE = "season";

    /** Meta key carrying the season's icon key. */
    public static final String META_ICON = "icon";

    private final SeasonCalendar calendar;

    /**
     * Constructs the source.
     *
     * @param calendar the seasons that are served, and their dates
     */
    public SeasonAlmanacSource(SeasonCalendar calendar) {
        this.calendar = calendar;
    }

    @Override
    public List<AlmanacEvent> events(LocalDate from, LocalDate to) {
        List<AlmanacEvent> events = new ArrayList<>();
        for (SeasonDto season : calendar.served()) {
            for (SeasonWindow window : season.windows()) {
                if (window.end().isBefore(from) || window.start().isAfter(to)) {
                    continue;
                }
                events.add(new AlmanacEvent(window.start(), window.end(), AlmanacKind.ALMANAC, TYPE,
                        season.label(), words(season, window.start().getYear() == from.getYear()),
                        AlmanacEvent.metaOf(META_CODE, season.code(), META_ICON, season.icon()), List.of()));
            }
        }
        return events;
    }

    /** The served seasons themselves: a feed built from a different list is out of date. */
    @Override
    public Object revision() {
        return calendar.served();
    }

    /** This year's report where there is one, else when the season is usually at its best. */
    private static String words(SeasonDto season, boolean thisYear) {
        if (thisYear && season.reported() != null) {
            return season.reported() + ".";
        }
        String when = season.when();
        boolean part = when.startsWith("Early ") || when.startsWith("Mid-") || when.startsWith("Late ");
        String said = part ? Character.toLowerCase(when.charAt(0)) + when.substring(1) : when;
        return "Usually at its best " + (said.contains(" to ") ? "from " : "in ") + said + ".";
    }
}
