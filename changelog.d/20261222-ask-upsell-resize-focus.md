### Fixed — focus is kept when a resize takes the Ask upsell from phone to desktop

Resizing from below 640px to 1024px or wider with the Ask upsell open left keyboard focus on the page body. The
width band behind Ask PhotoCast (`useAskSurface`) now reads its media queries together, so it no longer passes
through a tablet band on the way, and focus lands on the new Ask field.
