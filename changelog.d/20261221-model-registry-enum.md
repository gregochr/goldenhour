### Changed — the evaluation model enum carries its label, price tier and request style

Every `EvaluationModel` constant now has to state its display label, price tier and request style,
so a new model cannot be added without them (a missed request rule or token ceiling was silent).
The strategy map is built from `selectable()`, and local H2 files widen every model column. A new
frontend test reads the enum and fails, naming the constant, when a label, colour or Models-screen
description is missing. No request sent for an existing model has changed.
