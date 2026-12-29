### Changed — aurora and dark-sky nights speak words, not stars

- On the map view an aurora or astro night now says Worth it, Maybe or Poor with the matching mark, on labels, the window
  menu, the Regions menu, the place card, the filter and the legend, as sunrise and sunset already do. An aurora 5 is
  also Standout; an astro night never is, because any clear, moonless night rates 5.
- Night marks are the same "Lit end" marks as sunset's. On an aurora night the amber and orange ones are green.
- The aurora banner names the best place with its mark and word. On a narrow phone it draws the mark alone and still
  speaks the word (Poor is always printed), and at 320px the place name takes a line of its own so that it can be read.
- The phone's "Other windows" button names a night's kind ("Aurora Tonight"), and the legend uses the plain words.
- Past sunrises and sunsets, "How was it?" and the history graph keep their stars. No rating or threshold changed.
- Ask PhotoCast says night ratings in words too: in its summary and reasons, on its night cards and on its map picks,
  where an aurora pick's mark stays green whatever the map is showing. The prompt now says that a rating is
  about how good a place would be, never that the aurora will be seen. Stored Ready answers change wording when the
  next precompute replaces them.
- The guide and FAQ say the same, including why a dark-sky night stops at Worth it.
- Ask never calls a dark-sky (astro) night a Standout: the prompt says so, and the server rewrites the model's text
  where it does so anyway.
