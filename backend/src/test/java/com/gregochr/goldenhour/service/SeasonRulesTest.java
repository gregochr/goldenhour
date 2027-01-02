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
        return new SeasonWindow(LocalDate.parse(from), LocalDate.parse(to), false);
    }

    private static SeasonWindow out(String from, String to) {
        return new SeasonWindow(LocalDate.parse(from), LocalDate.parse(to), true);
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
                .contains(out("2026-08-04", "2026-08-31"));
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
                .contains(out("2026-09-20", "2026-10-26"));
    }

    @Test
    @DisplayName("a very late report never crosses New Year")
    void lateReportStopsAtYearEnd() {
        assertThat(SeasonRules.window(MonthDay.of(12, 1), MonthDay.of(12, 20), LocalDate.of(2026, 12, 25), null,
                2026)).contains(out("2026-12-25", "2026-12-31"));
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
        LocalDate outOn = LocalDate.of(2026, 8, 4);
        assertThat(SeasonRules.beganOn(outOn, LocalDate.of(2026, 12, 31))).isEqualTo("Began on 4 August this year");
        assertThat(SeasonRules.beganOn(outOn, LocalDate.of(2027, 1, 1))).isEqualTo("Began on 4 August");
    }

    @ParameterizedTest
    @CsvSource({
        "01-20,02-28,2026-12-28,2027",
        "08-10,09-15,2026-08-04,2026",
        "12-20,12-31,2027-01-03,2026",
        "02-29,03-31,2027-12-31,2028",
        "02-29,03-31,2028-02-29,2028",
    })
    @DisplayName("a report belongs to the year whose usual day is closest")
    void reportYear(String start, String end, LocalDate reported, int year) {
        MonthDay first = SeasonRules.parseDay(start).orElseThrow();
        assertThat(SeasonRules.reportYear(first, SeasonRules.parseDay(end).orElseThrow(), first, reported))
                .hasValue(year);
    }

    @ParameterizedTest
    @CsvSource({"2026-06-11,true", "2026-06-10,false", "2026-10-09,true", "2026-10-10,false"})
    @DisplayName("a report 60 days from the usual day counts, and 61 does not")
    void reportLimit(LocalDate reported, boolean counts) {
        assertThat(SeasonRules.reportYear(START, START, START, reported).isPresent()).isEqualTo(counts);
    }

    @Test
    @DisplayName("a date inside the usual dates always counts, however far from the day measured from")
    void insideTheSeasonAlwaysCounts() {
        MonthDay start = MonthDay.of(6, 1);
        MonthDay end = MonthDay.of(8, 31);

        assertThat(SeasonRules.window(start, end, null, LocalDate.of(2026, 6, 10), 2026))
                .contains(dates("2026-06-01", "2026-06-09"));
        assertThat(SeasonRules.window(start, end, LocalDate.of(2026, 8, 20), null, 2026))
                .contains(out("2026-08-20", "2026-08-31"));
    }

    @ParameterizedTest
    @CsvSource({"2026-04-02,06-01,true", "2026-04-01,06-01,false", "2026-10-30,08-31,true", "2026-10-31,08-31,false"})
    @DisplayName("outside the usual dates, 60 days from the day measured from counts and 61 does not")
    void outsideTheSeasonIsLimited(LocalDate reported, String measured, boolean counts) {
        assertThat(SeasonRules.reportYear(MonthDay.of(6, 1), MonthDay.of(8, 31),
                SeasonRules.parseDay(measured).orElseThrow(), reported).isPresent()).isEqualTo(counts);
    }

    @Test
    @DisplayName("a stored report far from the usual dates moves nothing")
    void farReportIgnored() {
        assertThat(SeasonRules.window(START, END, LocalDate.of(2026, 3, 1), LocalDate.of(2027, 3, 1), 2026))
                .contains(dates("2026-08-10", "2026-09-15"));
    }

    @Test
    @DisplayName("out in late December opens the January season, in one window across New Year")
    void earlyReportBeforeNewYear() {
        MonthDay start = MonthDay.of(1, 20);
        MonthDay end = MonthDay.of(2, 28);
        LocalDate outOn = LocalDate.of(2026, 12, 28);

        assertThat(SeasonRules.window(start, end, outOn, null, 2027)).contains(out("2026-12-28", "2027-02-28"));
        assertThat(SeasonRules.window(start, end, outOn, null, 2026)).contains(dates("2026-01-20", "2026-02-28"));
    }

    @Test
    @DisplayName("over in early January ends December's season and leaves next December alone")
    void lateOverAfterNewYear() {
        MonthDay start = MonthDay.of(12, 20);
        MonthDay end = MonthDay.of(12, 31);
        LocalDate overOn = LocalDate.of(2027, 1, 5);

        assertThat(SeasonRules.window(start, end, null, overOn, 2026)).contains(dates("2026-12-20", "2027-01-04"));
        assertThat(SeasonRules.window(start, end, null, overOn, 2027)).contains(dates("2027-12-20", "2027-12-31"));
    }
}
