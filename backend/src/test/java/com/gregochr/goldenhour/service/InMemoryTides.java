package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.mockito.stubbing.Answer;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import static org.mockito.Mockito.mock;

/**
 * A {@code tide_extreme} table held in a list, behind a mock of the repository. It implements the queries the
 * fetch paths use and fails on any other, so a test can ask what is stored after a fetch.
 */
final class InMemoryTides {

    private final List<TideExtremeEntity> rows = new ArrayList<>();
    private boolean refuseWrites;

    private final TideExtremeRepository repository = mock(TideExtremeRepository.class, call -> {
        Object[] args = call.getArguments();
        return switch (call.getMethod().getName()) {
            case "saveAll" -> save((Iterable<?>) args[0]);
            case "findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc" ->
                    between((LocalDateTime) args[1], (LocalDateTime) args[2]);
            case "findLatestEventTimeFrom" -> from((LocalDateTime) args[1])
                    .map(TideExtremeEntity::getEventTime).max(Comparator.naturalOrder()).orElse(null);
            case "findOldestFetchedAtFrom" -> from((LocalDateTime) args[1])
                    .map(TideExtremeEntity::getFetchedAt).min(Comparator.naturalOrder()).orElse(null);
            case "deleteByLocationIdAndEventTimeBetween" -> {
                rows.removeAll(between((LocalDateTime) args[1], (LocalDateTime) args[2]));
                yield null;
            }
            default -> throw new AssertionError("Unexpected query " + call.getMethod().getName());
        };
    });

    /** A tide every six hours from {@code from} to {@code to}: what a fully stored stretch looks like. */
    static List<TideExtremeEntity> rowsEverySixHours(LocalDateTime from, LocalDateTime to) {
        List<TideExtremeEntity> held = new ArrayList<>();
        for (LocalDateTime at = from; at.isBefore(to); at = at.plusHours(6)) {
            held.add(TideExtremeEntity.builder().locationId(1L).eventTime(at).type(TideExtremeType.HIGH)
                    .heightMetres(BigDecimal.ONE).fetchedAt(at).build());
        }
        return held;
    }

    /** Answers a stored-tides query from {@code held}, by the bounds it is asked with. */
    static Answer<List<TideExtremeEntity>> answering(List<TideExtremeEntity> held) {
        return call -> held.stream()
                .filter(r -> !r.getEventTime().isBefore(call.getArgument(1))
                        && !r.getEventTime().isAfter(call.getArgument(2)))
                .toList();
    }

    TideExtremeRepository repository() {
        return repository;
    }

    /** Makes every later save fail, as a database refusing the write would. */
    void refuseWrites() {
        refuseWrites = true;
    }

    /** Stores a tide, High and Low by turns of the six-hour slot it falls in. */
    void add(LocalDateTime at, TideExtremeType type, LocalDateTime fetchedAt) {
        rows.add(TideExtremeEntity.builder().locationId(1L).eventTime(at).type(type)
                .heightMetres(BigDecimal.ONE).fetchedAt(fetchedAt).build());
    }

    /** Every stored event time, in order. */
    List<LocalDateTime> times() {
        return rows.stream().map(TideExtremeEntity::getEventTime).sorted().toList();
    }

    private java.util.stream.Stream<TideExtremeEntity> from(LocalDateTime start) {
        return rows.stream().filter(r -> !r.getEventTime().isBefore(start));
    }

    private List<TideExtremeEntity> between(LocalDateTime from, LocalDateTime to) {
        return from(from).filter(r -> !r.getEventTime().isAfter(to))
                .sorted(Comparator.comparing(TideExtremeEntity::getEventTime)).toList();
    }

    private List<TideExtremeEntity> save(Iterable<?> entities) {
        if (refuseWrites) {
            throw new IllegalStateException("write refused");
        }
        List<TideExtremeEntity> saved = new ArrayList<>();
        entities.forEach(e -> saved.add((TideExtremeEntity) e));
        for (TideExtremeEntity next : saved) {
            if (rows.stream().anyMatch(r -> r.getEventTime().equals(next.getEventTime())
                    && r.getType() == next.getType())) {
                throw new AssertionError("uq_tide_extreme: " + next.getEventTime());
            }
            rows.add(next);
        }
        return saved;
    }
}
