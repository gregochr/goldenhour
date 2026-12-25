### Tests — Probe values are copied in layout effects

Several test probes copied a context value in a passive effect, so a test waiting for the DOM could read the previous value on a loaded machine.
The shared Ask harness and the other probes of that shape now copy it in a layout effect, which runs in the same commit as the DOM.
