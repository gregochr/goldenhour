### Changed — eight small components brought under the complexity limit

Batch N1 of the frontend debt plan. `WindowComingUpWarning`, `WindowWarningsBody`, `PasswordInput` and `CloseButton`
lose no-op `= undefined` defaults; `AskField`, `ScoreBar`, `NlcSightingBanner` and `ComingUpOutsideDoor` each move a
few choices into a small helper or a constant word set. Nothing is drawn, announced or behaves differently, and new
tests pin the choices that moved. Eight lint suppression rows are gone.
