package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.exception.SeasonConflictException;
import com.gregochr.goldenhour.model.AdminSeasonDto;
import com.gregochr.goldenhour.model.SeasonDto;
import com.gregochr.goldenhour.model.SeasonRequest;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.time.LocalDate;
import java.time.MonthDay;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.OptionalInt;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The admin's list of seasons: read, add, change and delete.
 */
@Service
public class SeasonService {

    /** The shipped icons; only new artwork needs a release. A row added by SQL may name another. */
    static final Set<String> ICONS = Set.of("flower", "bell", "sprig", "leaf", "berry");

    private static final int MAX_LABEL = 40;
    private static final int MAX_CODE = 30;
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern NOT_CODE = Pattern.compile("[^a-z0-9]+");
    private static final Logger LOG = LoggerFactory.getLogger(SeasonService.class);

    private final SeasonRepository seasonRepository;
    private final LocationSeasonRepository linkRepository;
    private final SeasonCalendar calendar;

    /**
     * Constructs the service.
     *
     * @param seasonRepository the seasons
     * @param linkRepository   the links, counted before a delete
     * @param calendar         words the seasons and is told of changes
     */
    public SeasonService(SeasonRepository seasonRepository, LocationSeasonRepository linkRepository,
            SeasonCalendar calendar) {
        this.seasonRepository = seasonRepository;
        this.linkRepository = linkRepository;
        this.calendar = calendar;
    }

    /**
     * Every season, switched-off ones included, by start day then code.
     *
     * @return the admin rows
     */
    public List<AdminSeasonDto> list() {
        return seasonRepository.findAll().stream()
                .sorted(Comparator.comparing(SeasonEntity::getStartDay).thenComparing(SeasonEntity::getCode))
                .map(this::toAdmin)
                .toList();
    }

    /**
     * Adds a season, making its code from its name.
     *
     * @param request the season
     * @return the new row
     * @throws IllegalArgumentException if a field is missing or wrong, or the name is taken (HTTP 400)
     */
    @Transactional
    public AdminSeasonDto create(SeasonRequest request) {
        SeasonEntity season = new SeasonEntity();
        String label = requireValid(request, null);
        requireFreeLabel(label);
        season.setCode(codeFor(label));
        apply(season, request, label);
        SeasonEntity saved = seasonRepository.save(season);
        calendar.invalidate();
        LOG.info("Added season '{}'", saved.getCode());
        return toAdmin(saved);
    }

    /**
     * Replaces a season's name, icon, days and report. The code never changes.
     *
     * @param code    the season
     * @param request the new values
     * @return the updated row
     * @throws NoSuchElementException   if no season has that code (HTTP 404)
     * @throws IllegalArgumentException if a field is missing or wrong, or the name is taken (HTTP 400)
     */
    @Transactional
    public AdminSeasonDto update(String code, SeasonRequest request) {
        SeasonEntity season = find(code);
        String label = requireValid(request, season);
        if (!label.equalsIgnoreCase(season.getLabel())) {
            requireFreeLabel(label);
        }
        apply(season, request, label);
        SeasonEntity saved = seasonRepository.save(season);
        calendar.invalidate();
        LOG.info("Updated season '{}'", saved.getCode());
        return toAdmin(saved);
    }

    /**
     * Deletes a season no place has.
     *
     * @param code the season
     * @throws NoSuchElementException  if no season has that code (HTTP 404)
     * @throws SeasonConflictException if places have it (HTTP 409)
     */
    @Transactional
    public void delete(String code) {
        SeasonEntity season = find(code);
        long places = linkRepository.countBySeason(season.getId());
        if (places > 0) {
            throw new SeasonConflictException("'" + season.getLabel() + "' has " + places
                    + (places == 1 ? " place" : " places") + ". Remove it from them first, or switch it off");
        }
        seasonRepository.delete(season);
        calendar.invalidate();
        LOG.info("Deleted season '{}'", season.getCode());
    }

    private SeasonEntity find(String code) {
        return seasonRepository.findByCode(code)
                .orElseThrow(() -> new NoSuchElementException("No season '" + code + "'"));
    }

    private static String requireValid(SeasonRequest request, SeasonEntity stored) {
        String label = request.label() == null ? "" : request.label().strip();
        if (label.isEmpty() || label.length() > MAX_LABEL) {
            throw new IllegalArgumentException("The name must be 1 to " + MAX_LABEL + " characters");
        }
        if (request.icon() == null || !ICONS.contains(request.icon())) {
            throw new IllegalArgumentException("The icon must be one of flower, bell, sprig, leaf, berry");
        }
        MonthDay start = SeasonRules.parseDay(request.startDay())
                .orElseThrow(() -> new IllegalArgumentException("The first day must be a date as MM-dd"));
        MonthDay end = SeasonRules.parseDay(request.endDay())
                .orElseThrow(() -> new IllegalArgumentException("The last day must be a date as MM-dd"));
        if (start.isAfter(end)) {
            throw new IllegalArgumentException("The first day must not be after the last: a season cannot cross "
                    + "New Year");
        }
        requireUsableReport(request, stored, start, end);
        return label;
    }

    /**
     * Refuses a report this request puts, or leaves, somewhere new. One already stored and untouched, with the usual
     * dates unchanged, never blocks another edit: {@link SeasonRules} ignores it if it is wrong.
     */
    private static void requireUsableReport(SeasonRequest request, SeasonEntity stored, MonthDay start,
            MonthDay end) {
        boolean moved = stored == null || !request.startDay().equals(stored.getStartDay())
                || !request.endDay().equals(stored.getEndDay());
        boolean out = moved || !Objects.equals(request.outOn(), stored.getOutOn());
        boolean over = moved || !Objects.equals(request.overOn(), stored.getOverOn());
        OptionalInt outYear = reportYear(start, end, start, request.outOn());
        OptionalInt overYear = reportYear(start, end, end, request.overOn());
        if (out && request.outOn() != null && outYear.isEmpty()) {
            throw new IllegalArgumentException(tooFar("out", "first"));
        }
        if (over && request.overOn() != null && overYear.isEmpty()) {
            throw new IllegalArgumentException(tooFar("over", "last"));
        }
        if ((out || over) && outYear.isPresent() && outYear.equals(overYear)
                && request.overOn().isBefore(request.outOn())) {
            throw new IllegalArgumentException("It cannot be over before it was out");
        }
    }

    private static OptionalInt reportYear(MonthDay start, MonthDay end, MonthDay measured, LocalDate reported) {
        return reported == null ? OptionalInt.empty() : SeasonRules.reportYear(start, end, measured, reported);
    }

    private static String tooFar(String report, String day) {
        return "The \"" + report + "\" date is more than " + SeasonRules.MAX_REPORT_DAYS
                + " days from the season's usual " + day
                + " day. To move the season, change its dates instead and clear this one.";
    }

    private void requireFreeLabel(String label) {
        if (seasonRepository.existsByLabelIgnoreCase(label)) {
            throw new IllegalArgumentException("A season named '" + label + "' already exists");
        }
    }

    private String codeFor(String label) {
        String plain = MARKS.matcher(Normalizer.normalize(label, Normalizer.Form.NFD)).replaceAll("");
        String slug = trimHyphens(NOT_CODE.matcher(plain.toLowerCase(Locale.ROOT)).replaceAll("-"));
        if (slug.isEmpty()) {
            slug = "season";
        }
        slug = trimHyphens(slug.substring(0, Math.min(slug.length(), MAX_CODE)));
        String code = slug;
        for (int n = 2; seasonRepository.existsByCode(code); n++) {
            String suffix = "-" + n;
            code = slug.substring(0, Math.min(slug.length(), MAX_CODE - suffix.length())) + suffix;
        }
        return code;
    }

    private static String trimHyphens(String text) {
        int from = 0;
        int to = text.length();
        while (from < to && text.charAt(from) == '-') {
            from++;
        }
        while (to > from && text.charAt(to - 1) == '-') {
            to--;
        }
        return text.substring(from, to);
    }

    private static void apply(SeasonEntity season, SeasonRequest request, String label) {
        season.setLabel(label);
        season.setIcon(request.icon());
        season.setStartDay(request.startDay());
        season.setEndDay(request.endDay());
        season.setOutOn(request.outOn());
        season.setOverOn(request.overOn());
        if (request.enabled() != null) {
            season.setEnabled(request.enabled());
        }
    }

    private AdminSeasonDto toAdmin(SeasonEntity row) {
        SeasonDto served = calendar.describe(row);
        SeasonCalendar.CurrentReports current = calendar.currentReports(row);
        return new AdminSeasonDto(served.code(), served.label(), served.icon(), served.when(), served.reported(),
                served.windows(), row.getStartDay(), row.getEndDay(), row.getOutOn(), row.getOverOn(), current.outOn(),
                current.overOn(),
                row.isEnabled(), linkRepository.countBySeason(row.getId()));
    }
}
