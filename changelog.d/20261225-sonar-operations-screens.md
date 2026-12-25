### Changed — Operations screens cleared of SonarCloud findings

No behaviour changes. Promises that are meant to run alone now say so with `void`, the global number functions are
written as `Number.*`, and the two user panels share one email pattern that accepts exactly what the old one did
without its slow backtracking (`utils/emailPattern.js`).
