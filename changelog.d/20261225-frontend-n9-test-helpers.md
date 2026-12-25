### Changed — the controls scanner and two Ask test files are smaller

Test code only. The controls guard's scanner now reads each kind of syntax node in its own named function, and the
places, cards and briefing context that `AskMapLinkage` and `AskPeekChain` each carried live once in
`askMapFixtures.js`. Five findings leave the ESLint suppressions list.
