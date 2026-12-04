### Engineering — StubAskEngine split into keyword, spots, night and events scripts

The local stub Ask engine's keyword tests and its three scripts (where-and-when, night sky, events) now live in four small package-private classes, `StubQuestionWords`, `StubSpotsScript`, `StubNightScript` and `StubEventsScript`, with `StubFailure` as its own file; `StubAskEngine` keeps the bean, `run` and the thread answer. Every answer string, pick order and failure message is unchanged; the code-metrics budget drops from 472 to 461.
