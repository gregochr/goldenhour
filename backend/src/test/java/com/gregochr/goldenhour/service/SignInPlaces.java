package com.gregochr.goldenhour.service;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

/** How many places a key still has, for the sign-in tests. */
final class SignInPlaces {

    /** Stops a counter that admits everything from being drained for ever. */
    private static final int MOST = 11;

    private SignInPlaces() {
    }

    /**
     * Takes places until refused and gives them all back.
     *
     * @param take takes one place
     * @return how many were taken: the limit less the failures and attempts in progress
     */
    static int left(Supplier<Optional<SignInFailureCounter.Place>> take) {
        List<SignInFailureCounter.Place> taken = new ArrayList<>();
        Optional<SignInFailureCounter.Place> next = take.get();
        while (next.isPresent() && taken.size() < MOST) {
            taken.add(next.get());
            next = take.get();
        }
        taken.forEach(place -> place.settle(false));
        return taken.size();
    }
}
