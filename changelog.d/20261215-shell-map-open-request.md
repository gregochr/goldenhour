### Refactor — WindowFirstShell's openMapBody becomes pure helpers

The decisions inside `openMapBody` (the request's defaults, the door a request becomes, and the address the map view is seeded with) moved into pure helpers in `utils/mapOpenRequest.js`, with no visible change; the body keeps every setter call and the call order. The frontend lint suppression sum falls by one (338 to 337 on main as of this change).
