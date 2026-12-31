package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.SeasonWindow;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.LocalDate;
import java.time.MonthDay;

import static org.assertj.core.api.Assertions.assertThat;

/** The date rules of a season. */
class SeasonRulesTest {

    private static final MonthDay START = MonthDay.of(8, 10);
    private static final MonthDay END = MonthDay.of(9, 15);

    private static SeasonWindow dates(String from, String to) {
        return new SeasonWindow(LocalDate.parse(from), LocalDate.parse(to));
    }

    @ParameterizedTest
    @CsvSource({"01-01,1,1", "02-29,2,29", "12-31,12,31", "04-30,4,30"})
    @DisplayName("a real MM-dd reads")
    void parsesRealDays(String text, int month, int day) {
        assertThat(SeasonRules.parseDay(text)).contains(MonthDay.of(month, day));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"13-01", "00-10", "04-31", "02-30", "4-18", "04/18", "04-1 ", "abcde"})
    @DisplayName("anything else does not")
    void refusesUnrealDays(String text) {
        assertThat(SeasonRules.parseDay(text)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({
        "08-10,09-15,Mid-August to mid-September",
        "04-18,05-18,Mid-April to mid-May",
        "08-09,09-20,Early August to mid-September",
        "08-21,09-21,Late August to late September",
        "04-01,04-30,April",
        "06-01,08-31,June to August",
        "02-01,02-28,February",
        "04-10,04-20,Mid-April",
        "04-02,04-30,Early April to late April",
    })
    @DisplayName("the usual dates are worded in thirds of a month, or whole months")
    void words(String start, String end, String expected) {
        assertThat(SeasonRules.when(SeasonRules.parseDay(start).orElseThrow(),
                SeasonRules.parseDay(end).orElseThrow())).isEqualTo(expected);
    }

    @Test
    @DisplayName("with no report the window is the usual dates")
    void usualDates() {
        assertThat(SeasonRules.window(START, END, null, null, 2026)).contains(dates("2026-08-10", "2026-09-15"));
    }

    @Test
    @DisplayName("a report moves this year's start and end; over is the first day it is off")
    void reportApplies() {
        assertThat(SeasonRules.window(START, END, LocalDate.of(2026, 8, 4), LocalDate.of(2026, 9, 1), 2026))
                .contains(dates("2026-08-04", "2026-08-31"));
    }

    @Test
    @DisplayName("another year's report is ignored")
    void otherYearsReportIgnored() {
        assertThat(SeasonRules.window(START, END, LocalDate.of(2025, 8, 4), LocalDate.of(2025, 9, 1), 2026))
                .contains(dates("2026-08-10", "2026-09-15"));
    }

    @Test
    @DisplayName("out after the usual end keeps the usual length from that day")
    void veryLateReport() {
        assertThat(SeasonRules.window(START, END, LocalDate.of(2026, 9, 20), null, 2026))
                .contains(dates("2026-09-20", "2026-10-26"));
    }

    @Test
    @DisplayName("a very late report never crosses New Year")
    void lateReportStopsAtYearEnd() {
        assertThat(SeasonRules.window(MonthDay.of(12, 1), MonthDay.of(12, 20), LocalDate.of(2026, 12, 25), null,
                2026)).contains(dates("2026-12-25", "2026-12-31"));
    }

    @Test
    @DisplayName("reported over before it would start leaves no window")
    void overBeforeStart() {
        assertThat(SeasonRules.window(START, END, null, LocalDate.of(2026, 8, 10), 2026)).isEmpty();
        assertThat(SeasonRules.window(START, END, null, LocalDate.of(2026, 8, 11), 2026))
                .contains(dates("2026-08-10", "2026-08-10"));
    }

    @Test
    @DisplayName("29 February reads as 28 February in other years")
    void leapDay() {
        assertThat(SeasonRules.window(MonthDay.of(2, 29), MonthDay.of(3, 5), null, null, 2027))
                .contains(dates("2027-02-28", "2027-03-05"));
    }

    @Test
    @DisplayName("the report is worded with the day and month")
    void reportedWording() {
        assertThat(SeasonRules.reportedOut(LocalDate.of(2026, 8, 4))).isEqualTo("Reported out on 4 August");
    }
}
