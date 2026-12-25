### Fixed — Coming up stays on the page when a tide lookup fails

If the database could not answer one of the tide questions, the whole Coming up list could go missing,
meteor showers and eclipses included. Now only the tide card shows less, and if a full list is already
up for the day it stays until the lookup works again or until midnight. A shortened list is tried again
after five minutes.
