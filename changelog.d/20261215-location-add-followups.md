### Fixed — A hung location save no longer leaves the Add form stuck

Adding a location now gives up waiting after 90 seconds instead of showing "Adding…" for ever when the request is lost.
Because the server may still have saved the place, the list is re-read and the form says the location may have been
added and to check the list before adding it again; nothing typed is lost. Other failures behave as before.

Test-only: the location management tests share one set of API mocks and one prop-contract helper (removing the
duplication SonarCloud flagged), and the add flow has a deterministic test suite driven by test-controlled promises.
`AskSnapshotBuilder.laterTides` lost a dead `fact == null` check: `BriefingWindow` copies its facts with
`List.copyOf`, which refuses a null, so a null fact can never arrive.
