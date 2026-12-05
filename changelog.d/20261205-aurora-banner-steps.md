### Refactor — AuroraBanner.jsx's long functions become named steps

The aurora banner's wording, gating and door logic moved into `utils/auroraBannerModel.js`, its focus bookkeeping into `hooks/useAuroraBannerFocus.js`, and its card, strip and small parts into `AuroraBanner*.jsx` files. No visible change.
