### Internal — the Travel days view in smaller pieces

Operations → Travel days behaves as before. Reading the list back, following the shown month and returning focus to a
calendar day are now their own hooks (`useTravelReadBack`, `useShownMonth`, `useReturnToDay`), and the panel's
names and notices are pure functions. The view's complexity suppression is gone; its length and statement ones stay
(`docs/engineering/frontend-debt-plan.md`, D9).
