package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.CyclePlaceEvidence;
import com.gregochr.goldenhour.model.CyclePlaceEvidence.FailureKind;
import com.gregochr.goldenhour.model.CyclePlaceEvidence.Lane;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/** Direct tests of {@link LikeEvidence}: one case per branch of the like-evidence rule. */
class LikeEvidenceTest {

    private static CyclePlaceEvidence sky(boolean succeeded) {
        return succeeded
                ? new CyclePlaceEvidence(false, false, Set.of(Lane.SKY), Set.of())
                : new CyclePlaceEvidence(false, false, Set.of(), Set.of(Lane.SKY));
    }

    private static CyclePlaceEvidence collection(boolean failed) {
        // A collection that ran and did not error is evidenced by the place having got through.
        return failed
                ? new CyclePlaceEvidence(false, true, Set.of(), Set.of())
                : new CyclePlaceEvidence(true, false, Set.of(), Set.of());
    }

    private static List<CyclePlaceEvidence> skyCycle(int succeeded, int failed) {
        List<CyclePlaceEvidence> all = new ArrayList<>();
        for (int i = 0; i < succeeded; i++) {
            all.add(sky(true));
        }
        for (int i = 0; i < failed; i++) {
            all.add(sky(false));
        }
        return all;
    }

    @Test
    @DisplayName("one sky failure among ten sky results is countable as EVALUATION")
    void oneOfTen_isEvaluation() {
        List<CyclePlaceEvidence> all = skyCycle(9, 1);

        assertThat(LikeEvidence.of(all).countableKind(sky(false))).isEqualTo(FailureKind.EVALUATION);
    }

    @Test
    @DisplayName("exactly half of the other sky places through is countable (inclusive)")
    void exactlyHalf_isCountable() {
        // 2 through, 3 failed: for a failed place the others are 4, 2 through; 2*2 == 4.
        List<CyclePlaceEvidence> all = skyCycle(2, 3);

        assertThat(LikeEvidence.of(all).countableKind(sky(false))).isEqualTo(FailureKind.EVALUATION);
    }

    @Test
    @DisplayName("just under half of the other sky places through is not countable")
    void justUnderHalf_isNotCountable() {
        // 1 through, 4 failed: others are 4, 1 through; 1*2 < 4.
        List<CyclePlaceEvidence> all = skyCycle(1, 4);

        assertThat(LikeEvidence.of(all).countableKind(sky(false))).isNull();
    }

    @Test
    @DisplayName("a lone failed place has no like place, so it is not countable")
    void loneFailedPlace_isNotCountable() {
        List<CyclePlaceEvidence> all = skyCycle(0, 1);

        assertThat(LikeEvidence.of(all).countableKind(sky(false))).isNull();
    }

    @Test
    @DisplayName("a failure in a lane where nobody else got a result is not countable")
    void otherLaneSucceeded_isNotCountable() {
        CyclePlaceEvidence woodlandFailure =
                new CyclePlaceEvidence(false, false, Set.of(), Set.of(Lane.WOODLAND));
        List<CyclePlaceEvidence> all = new ArrayList<>(skyCycle(9, 0));
        all.add(woodlandFailure);

        assertThat(LikeEvidence.of(all).countableKind(woodlandFailure)).isNull();
    }

    @Test
    @DisplayName("a collection error is countable as COLLECTION when most collections ran clean")
    void collectionError_isCollection() {
        List<CyclePlaceEvidence> all = new ArrayList<>();
        all.add(collection(true));
        all.add(collection(false));
        all.add(collection(false));

        assertThat(LikeEvidence.of(all).countableKind(collection(true))).isEqualTo(FailureKind.COLLECTION);
    }

    @Test
    @DisplayName("a collection error is not countable when most collections errored")
    void collectionError_mostlyFailing_isNotCountable() {
        List<CyclePlaceEvidence> all = new ArrayList<>();
        all.add(collection(true));
        all.add(collection(true));
        all.add(collection(true));
        all.add(collection(false));

        // 4 attempted, 1 clean: the failed place's others are 3, 1 clean; 1*2 < 3.
        assertThat(LikeEvidence.of(all).countableKind(collection(true))).isNull();
    }

    @Test
    @DisplayName("COLLECTION is preferred over EVALUATION when both qualify")
    void collectionPreferred() {
        CyclePlaceEvidence both = new CyclePlaceEvidence(false, true, Set.of(), Set.of(Lane.SKY));
        List<CyclePlaceEvidence> all = new ArrayList<>(skyCycle(3, 0));
        all.add(both);

        assertThat(LikeEvidence.of(all).countableKind(both)).isEqualTo(FailureKind.COLLECTION);
    }

    @Test
    @DisplayName("EVALUATION counts when collection does not qualify but a failed lane does")
    void collectionBad_laneGood_isEvaluation() {
        CyclePlaceEvidence both = new CyclePlaceEvidence(false, true, Set.of(), Set.of(Lane.SKY));
        List<CyclePlaceEvidence> all = new ArrayList<>(skyCycle(3, 0));
        all.add(both);
        all.add(collection(true));
        all.add(collection(true));
        all.add(collection(true));
        all.add(collection(true));

        assertThat(LikeEvidence.of(all).countableKind(both)).isEqualTo(FailureKind.EVALUATION);
    }

    @Test
    @DisplayName("a place with nothing recorded is neither attempted nor a like place")
    void nothingRecorded_isIgnored() {
        List<CyclePlaceEvidence> all = new ArrayList<>(skyCycle(1, 1));
        all.add(CyclePlaceEvidence.nothing());
        all.add(CyclePlaceEvidence.nothing());

        // others for the sky failure: 1, with 1 through: counts.
        assertThat(LikeEvidence.of(all).countableKind(sky(false))).isEqualTo(FailureKind.EVALUATION);
    }
}
