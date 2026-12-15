package com.gregochr.goldenhour.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.gregochr.goldenhour.service.LunarEclipseCatalog.Kind;
import com.gregochr.goldenhour.service.LunarEclipseCatalog.LunarEclipse;

import java.time.LocalDate;
import java.time.LocalDateTime;
import org.junit.jupiter.api.Test;

/**
 * Exact-message pins for each validation step of {@link LunarEclipse}'s compact constructor: the
 * mandatory-field null checks, and the total and partial contact checks.
 */
class LunarEclipseConstructionStepsTest {

    private static final LocalDate DATE = LocalDate.of(2030, 1, 1);
    private static final LocalDateTime P1 = LocalDateTime.of(2030, 1, 1, 1, 0, 0);
    private static final LocalDateTime U1 = LocalDateTime.of(2030, 1, 1, 2, 0, 0);
    private static final LocalDateTime U2 = LocalDateTime.of(2030, 1, 1, 3, 0, 0);
    private static final LocalDateTime MAX = LocalDateTime.of(2030, 1, 1, 4, 0, 0);
    private static final LocalDateTime U3 = LocalDateTime.of(2030, 1, 1, 5, 0, 0);
    private static final LocalDateTime U4 = LocalDateTime.of(2030, 1, 1, 6, 0, 0);
    private static final LocalDateTime P4 = LocalDateTime.of(2030, 1, 1, 7, 0, 0);

    private static LunarEclipse total(LocalDateTime u1, LocalDateTime u2, LocalDateTime max,
            LocalDateTime u3, LocalDateTime u4) {
        return new LunarEclipse(DATE, Kind.TOTAL, 1.2, P1, u1, u2, max, u3, u4, P4, null, null);
    }

    private static LunarEclipse partial(LocalDateTime u1, LocalDateTime u2, LocalDateTime max,
            LocalDateTime u3, LocalDateTime u4) {
        return new LunarEclipse(DATE, Kind.PARTIAL, 0.4, P1, u1, u2, max, u3, u4, P4, null, null);
    }

    @Test
    void nullDateIsNamed() {
        assertThatThrownBy(() -> new LunarEclipse(null, Kind.PARTIAL, 0.4, P1, U1, null, MAX, null, U4, P4,
                null, null)).isInstanceOf(NullPointerException.class).hasMessage("date");
    }

    @Test
    void nullKindIsNamed() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, null, 0.4, P1, U1, null, MAX, null, U4, P4,
                null, null)).isInstanceOf(NullPointerException.class).hasMessage("kind");
    }

    @Test
    void nullP1IsNamed() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.PARTIAL, 0.4, null, U1, null, MAX, null, U4, P4,
                null, null)).isInstanceOf(NullPointerException.class).hasMessage("p1");
    }

    @Test
    void nullU1IsNamed() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.PARTIAL, 0.4, P1, null, null, MAX, null, U4, P4,
                null, null)).isInstanceOf(NullPointerException.class).hasMessage("u1");
    }

    @Test
    void nullMaxIsNamed() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.PARTIAL, 0.4, P1, U1, null, null, null, U4, P4,
                null, null)).isInstanceOf(NullPointerException.class).hasMessage("max");
    }

    @Test
    void nullU4IsNamed() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.PARTIAL, 0.4, P1, U1, null, MAX, null, null, P4,
                null, null)).isInstanceOf(NullPointerException.class).hasMessage("u4");
    }

    @Test
    void nullP4IsNamed() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.PARTIAL, 0.4, P1, U1, null, MAX, null, U4, null,
                null, null)).isInstanceOf(NullPointerException.class).hasMessage("p4");
    }

    @Test
    void firstMissingMandatoryFieldWinsWhenSeveralAreNull() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.PARTIAL, 0.4, null, null, null, null, null, null,
                null, null, null)).isInstanceOf(NullPointerException.class).hasMessage("p1");
    }

    @Test
    void totalWithoutU2NamesBothContacts() {
        assertThatThrownBy(() -> total(U1, null, MAX, U3, U4))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("kind TOTAL requires u2/u3 non-null iff TOTAL, got u2=null u3=" + U3);
    }

    @Test
    void totalWithoutU3NamesBothContacts() {
        assertThatThrownBy(() -> total(U1, U2, MAX, null, U4))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("kind TOTAL requires u2/u3 non-null iff TOTAL, got u2=" + U2 + " u3=null");
    }

    @Test
    void totalContactsOutOfOrderListsAllFiveInstants() {
        assertThatThrownBy(() -> total(U1, MAX, U2, U3, U4))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("contacts out of order: u1=" + U1 + " u2=" + MAX + " max=" + U2
                        + " u3=" + U3 + " u4=" + U4);
    }

    @Test
    void wellOrderedTotalConstructsAndKeepsEveryContact() {
        LunarEclipse eclipse = total(U1, U2, MAX, U3, U4);

        assertThat(eclipse.u2()).isEqualTo(U2);
        assertThat(eclipse.u3()).isEqualTo(U3);
        assertThat(eclipse.max()).isEqualTo(MAX);
    }

    @Test
    void partialWithU2NamesBothContacts() {
        assertThatThrownBy(() -> partial(U1, U2, MAX, null, U4))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("kind PARTIAL requires u2/u3 non-null iff TOTAL, got u2=" + U2 + " u3=null");
    }

    @Test
    void partialWithU3NamesBothContacts() {
        assertThatThrownBy(() -> partial(U1, null, MAX, U3, U4))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("kind PARTIAL requires u2/u3 non-null iff TOTAL, got u2=null u3=" + U3);
    }

    @Test
    void partialMaxBeforeU1ListsThreeInstants() {
        assertThatThrownBy(() -> partial(MAX, null, U1, null, U4))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("contacts out of order: u1=" + MAX + " max=" + U1 + " u4=" + U4);
    }

    @Test
    void partialMaxAtU4IsOutOfOrder() {
        assertThatThrownBy(() -> partial(U1, null, U4, null, U4))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("contacts out of order: u1=" + U1 + " max=" + U4 + " u4=" + U4);
    }

    @Test
    void wellOrderedPartialConstructsWithNullU2AndU3() {
        LunarEclipse eclipse = partial(U1, null, MAX, null, U4);

        assertThat(eclipse.u2()).isNull();
        assertThat(eclipse.u3()).isNull();
    }

    @Test
    void magnitudeMismatchIsReportedBeforeContactOrder() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.TOTAL, 0.5, P1, MAX, U2, U1, U3, U4, P4, null, null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("kind TOTAL disagrees with umbralMagnitude 0.5");
    }

    @Test
    void p1AfterU1IsReportedBeforeKindContactChecks() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.TOTAL, 1.2, U1, P1, null, MAX, U3, U4, P4, null, null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("p1 must be before u1: " + U1 + " / " + P1);
    }

    @Test
    void u4AtP4IsReportedAfterKindContactChecks() {
        assertThatThrownBy(() -> new LunarEclipse(DATE, Kind.PARTIAL, 0.4, P1, U1, null, MAX, null, U4, U4,
                null, null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("u4 must be before p4: " + U4 + " / " + U4);
    }
}
