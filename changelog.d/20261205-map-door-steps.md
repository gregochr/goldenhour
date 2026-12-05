### Refactor — mapDoor.js's long functions become named steps

The four long, branchy functions in `frontend/src/utils/mapDoor.js` (`resolveDoor`, `normalizeMapTrigger`, `doorFromTrigger`, `outlierKeysOf`) are now thin sequences over small named, individually tested steps in the same module. No visible change; the file leaves the lint suppression baseline.
