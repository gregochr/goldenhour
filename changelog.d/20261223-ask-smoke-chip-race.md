### Fixed — an Ask smoke test that chose a map chip while the camera was still moving

"A place tapped while a night pick waits" read the first chip during the flight to the pick, when chips are still
leaving the frame, so it could tap a different place from the one it named. It now chooses once no chip is moving.
