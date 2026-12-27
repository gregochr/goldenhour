package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Which locations {@link SurgeCurveService#refresh} names as unparameterised: the order of its guards, and
 * that one location's skip leaves the others in the carrier.
 */
class SurgeCurveServiceRefreshTest {

    private static final LocalDate DAY = LocalDate.of(2026, 1, 20);

    private final SurgeCurveService service = new SurgeCurveService(new StormSurgeService());
    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
    private final Logger logger = (Logger) LoggerFactory.getLogger(SurgeCurveService.class);

    @BeforeEach
    void capture() {
        appender.start();
        logger.addAppender(appender);
    }

    @AfterEach
    void release() {
        logger.detachAppender(appender);
    }

    private static LocationEntity location(Long id, String name, boolean coastal, Double fetch,
            Double shelf, Double bearing) {
        return LocationEntity.builder().id(id).name(name).lat(54.84).lon(-1.33).enabled(true)
                .coastalTidal(coastal).effectiveFetchMetres(fetch).avgShelfDepthMetres(shelf)
                .shoreNormalBearingDegrees(bearing).build();
    }

    private static OpenMeteoForecastResponse forecast() {
        List<String> times = new ArrayList<>();
        for (int i = 0; i < 24; i++) {
            times.add(DAY.atStartOfDay().plusHours(i).toString().substring(0, 16));
        }
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(times);
        hourly.setPressureMsl(new ArrayList<>(Collections.nCopies(24, 975.0)));
        hourly.setWindSpeed10m(new ArrayList<>(Collections.nCopies(24, 20.0)));
        hourly.setWindDirection10m(new ArrayList<>(Collections.nCopies(24, 20)));
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return response;
    }

    private List<String> warnings() {
        return appender.list.stream().filter(e -> e.getLevel() == Level.WARN)
                .map(ILoggingEvent::getFormattedMessage).toList();
    }

    private static BriefingSlotBuilder.LocationWeather pairing(LocationEntity location,
            OpenMeteoForecastResponse forecast) {
        return new BriefingSlotBuilder.LocationWeather(location, forecast);
    }

    @Test
    @DisplayName("each missing parameter is named, with or without weather; inland and unsaved sites are not")
    void namesUnparameterised() {
        service.refresh(List.of(
                pairing(location(1L, "NoFetch", true, null, 28.0, 20.0), forecast()),
                pairing(location(2L, "NoShelf", true, 340_000.0, null, 20.0), null),
                pairing(location(3L, "NoBearing", true, 340_000.0, 28.0, null), new OpenMeteoForecastResponse()),
                pairing(location(4L, "Inland", false, null, null, null), forecast()),
                pairing(location(null, "Unsaved", true, null, null, null), forecast()),
                pairing(location(5L, "Good", true, 340_000.0, 28.0, 20.0), forecast())), List.of(DAY));

        assertThat(warnings()).containsExactly("Surge curve skipped for 3 coastal location(s) missing "
                + "fetch/shelf parameters: [NoFetch, NoShelf, NoBearing]");
        assertThat(service.getCached().forLocation(5L, DAY)).hasSize(24);
        assertThat(service.getCached().forLocation(1L, DAY)).isNull();
    }

    @Test
    @DisplayName("nothing is warned when every coastal site is parameterised")
    void noWarningWhenAllParameterised() {
        service.refresh(List.of(pairing(location(5L, "Good", true, 340_000.0, 28.0, 20.0), forecast())),
                List.of(DAY));

        assertThat(warnings()).isEmpty();
    }
}
