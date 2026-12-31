package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.model.AuroraNightsResponse;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.service.PlanHorizon;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraNightsService;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Which nights are answered: the running night when it started before UK today, then today to the last plan date.
 */
@Component
class NightHorizon {

    /**
     * The nights to answer.
     *
     * @param currentDate     the running or coming night
     * @param currentEndsAt   when it ends
     * @param today           the UK civil date
     * @param dates           the nights, in order
     * @param auroraNights    those of them offered as aurora nights
     */
    record Nights(LocalDate currentDate, Instant currentEndsAt, LocalDate today, List<LocalDate> dates,
            Set<LocalDate> auroraNights) {
    }

    private final AuroraForecastRunService auroraRunService;
    private final AuroraNightsService auroraNightsService;
    private final Clock clock;

    NightHorizon(AuroraForecastRunService auroraRunService, AuroraNightsService auroraNightsService, Clock clock) {
        this.auroraRunService = auroraRunService;
        this.auroraNightsService = auroraNightsService;
        this.clock = clock;
    }

    Nights nights() {
        CurrentNight current = auroraRunService.currentNight();
        AuroraNightsResponse offered = auroraNightsService.offeredNights();
        if (!offered.currentNightEndsAt().equals(current.endsAt())) {
            // Dawn passed between the two reads.
            current = auroraRunService.currentNight();
        }
        LocalDate today = PlanHorizon.today(clock);
        List<LocalDate> dates = new ArrayList<>();
        if (current.date().isBefore(today)) {
            dates.add(current.date());
        }
        for (LocalDate date = today; !date.isAfter(PlanHorizon.lastPlanDate(today)); date = date.plusDays(1)) {
            dates.add(date);
        }
        Set<LocalDate> auroraNights = offered.nights().stream().map(LocalDate::parse)
                .filter(dates::contains)
                .collect(Collectors.toSet());
        return new Nights(current.date(), current.endsAt(), today, dates, auroraNights);
    }
}
