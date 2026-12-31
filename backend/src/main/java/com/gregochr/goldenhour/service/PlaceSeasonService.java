package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationSeasonEntity;
import com.gregochr.goldenhour.entity.LocationSeasonId;
import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Checks and writes which seasons a place has. The only writer of {@code location_season} from the location form.
 */
@Service
public class PlaceSeasonService {

    private static final int MAX_NOTE = 90;

    private final SeasonRepository seasonRepository;
    private final LocationSeasonRepository linkRepository;
    private final SeasonCalendar calendar;

    /**
     * Constructs the service.
     *
     * @param seasonRepository the seasons
     * @param linkRepository   the links
     * @param calendar         told when links change
     */
    public PlaceSeasonService(SeasonRepository seasonRepository, LocationSeasonRepository linkRepository,
            SeasonCalendar calendar) {
        this.seasonRepository = seasonRepository;
        this.linkRepository = linkRepository;
        this.calendar = calendar;
    }

    /**
     * Checks a request's seasons without writing: every code known and named once, notes within length. A blank note
     * is read as none.
     *
     * @param requested the request's list, not null
     * @return note by season id, null values for no note
     * @throws IllegalArgumentException on the first failed check (HTTP 400)
     */
    public Map<Long, String> resolve(List<PlaceSeason> requested) {
        Map<Long, String> notes = new HashMap<>();
        for (PlaceSeason item : requested) {
            if (item == null || item.code() == null || item.code().isBlank()) {
                throw new IllegalArgumentException("Each season needs a code");
            }
            SeasonEntity season = seasonRepository.findByCode(item.code())
                    .orElseThrow(() -> new IllegalArgumentException("Unknown season '" + item.code() + "'"));
            if (notes.containsKey(season.getId())) {
                throw new IllegalArgumentException("The season '" + item.code() + "' is listed twice");
            }
            String note = item.note() == null || item.note().isBlank() ? null : item.note().strip();
            if (note != null && note.length() > MAX_NOTE) {
                throw new IllegalArgumentException(
                        "The note for '" + item.code() + "' must be at most " + MAX_NOTE + " characters");
            }
            notes.put(season.getId(), note);
        }
        return notes;
    }

    /**
     * Makes a place's seasons these: removed links are deleted, new ones inserted and a changed note updated, and a
     * link that stays is never deleted. An unchanged set writes nothing. Joins the caller's transaction.
     *
     * @param locationId the place
     * @param notes      the checked links from {@link #resolve}
     */
    @Transactional
    public void replace(Long locationId, Map<Long, String> notes) {
        Map<Long, String> added = new HashMap<>(notes);
        List<LocationSeasonEntity> removed = new ArrayList<>();
        boolean noteChanged = false;
        for (LocationSeasonEntity link : linkRepository.findByLocation(locationId)) {
            Long seasonId = link.getId().getSeasonId();
            if (!notes.containsKey(seasonId)) {
                removed.add(link);
                continue;
            }
            added.remove(seasonId);
            if (!Objects.equals(notes.get(seasonId), link.getNote())) {
                linkRepository.updateNote(locationId, seasonId, notes.get(seasonId));
                noteChanged = true;
            }
        }
        if (removed.isEmpty() && added.isEmpty() && !noteChanged) {
            return;
        }
        linkRepository.deleteAll(removed);
        List<LocationSeasonEntity> rows = new ArrayList<>(added.size());
        added.forEach((seasonId, note) -> rows.add(
                new LocationSeasonEntity(new LocationSeasonId(locationId, seasonId), note)));
        linkRepository.saveAll(rows);
        calendar.invalidate();
    }
}
