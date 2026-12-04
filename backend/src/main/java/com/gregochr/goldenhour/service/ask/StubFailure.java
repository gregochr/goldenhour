package com.gregochr.goldenhour.service.ask;

/** A tool returned an error the stub's fixed script cannot recover from. */
final class StubFailure extends Exception {

    private static final long serialVersionUID = 1L;

    StubFailure(String message) {
        super(message, null, false, false);
    }
}
