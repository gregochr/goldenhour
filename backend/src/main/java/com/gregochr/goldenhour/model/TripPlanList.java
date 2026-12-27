package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.gregochr.goldenhour.entity.TargetType;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * A reader's plans: the body of {@code GET}, {@code PUT} and {@code DELETE} under {@code /api/user/plans}
 * ({@code docs/engineering/plan-a-shoot-plan.md} section 3). Null fields are written.
 *
 * @param plans from yesterday on, earliest first
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record TripPlanList(List<Plan> plans) {

    /**
     * Copies the plans.
     *
     * @param plans the plans
     */
    public TripPlanList {
        plans = List.copyOf(plans);
    }

    /**
     * One plan.
     *
     * @param date          the event date
     * @param type          SUNRISE or SUNSET
     * @param locationIds   the places, in the order added
     * @param openedAt      when the page opened by itself, or null
     * @param outcomeDoneAt when "How was it?" was finished with, or null
     */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Plan(LocalDate date, TargetType type, List<Long> locationIds, Instant openedAt,
            Instant outcomeDoneAt) {

        /**
         * Copies the ids.
         *
         * @param date          the date
         * @param type          the type
         * @param locationIds   the places
         * @param openedAt      when opened
         * @param outcomeDoneAt when finished with
         */
        public Plan {
            locationIds = List.copyOf(locationIds);
        }
    }
}
