### Changed — the Ask provider is split into named hooks

Refactor only (frontend debt plan, R11): `context/AskContext.jsx` keeps the value every surface reads, and
takes its parts from `useAskSend` (send, a Ready tap and clear), `useAskRequests` (typed questions, retry, the
window chip), `useAskPicks` (the picks' cards and choosing them) and `utils/askAvailability.js`. No behaviour
change. New tests pin one request per question and what a late reply may still do.
