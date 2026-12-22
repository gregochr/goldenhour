### Refactor — Ask's entry derivations and upsell behaviour move out of the shell

The rules for which Ask entry is drawn moved to `utils/askEntry.js`, and the upsell's closing listeners and focus
repair moved to `hooks/useAskUpsell.js`. Nothing looks or behaves differently. The shell file's suppression rows are
unchanged.
