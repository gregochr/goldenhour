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
 * <p>The span is the season's true one, never clipped to the feed, with any report applied by the calendar.
 * The words always say when it is usually at its best; only the calendar's served report says it has begun.
 */
@Component
public class SeasonAlmanacSource implements AlmanacSource {

    /** The one wire type every season shares. */
    public static final String TYPE = "season";

    /** Meta key carrying the season's code. */
    public static final String META_CODE = "season";

    /** Meta key carrying the season's icon key. */
    public static final String META_ICON = "icon";

    /** Meta key present, as "true", only on the row whose words carry a report. */
    public static final String META_REPORTED = "reported";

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
                boolean reported = window.reported() && season.reported() != null;
                events.add(new AlmanacEvent(window.start(), window.end(), AlmanacKind.ALMANAC, TYPE,
                        season.label(), words(season, reported),
                        AlmanacEvent.metaOf(META_CODE, season.code(), META_ICON, season.icon(),
                                META_REPORTED, reported ? "true" : null), List.of()));
            }
        }
        return events;
    }

    /** The served seasons themselves: a feed built from a different list is out of date. */
    @Override
    public Object revision() {
        return calendar.served();
    }

    /** When the season is usually at its best, always, led by the served report on the window it opened. */
    private static String words(SeasonDto season, boolean reported) {
        String when = season.when();
        boolean part = when.startsWith("Early ") || when.startsWith("Mid-") || when.startsWith("Late ");
        String said = part ? Character.toLowerCase(when.charAt(0)) + when.substring(1) : when;
        String usually = "Usually at its best " + (said.contains(" to ") ? "from " : "in ") + said + ".";
        return reported ? season.reported() + ". " + usually : usually;
    }
}
