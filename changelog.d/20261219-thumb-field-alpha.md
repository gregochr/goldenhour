### Changed — one source for the thumbnail heat field's alpha

No visible change. The This week thumbnails always painted the heat field at an alpha of 206 (238 focused) in both themes; the light alpha spread added in #2303 never reached them (its changelog line saying the thumbnails take the theme's field alpha was not true). It is removed, and the 206 is now a named constant (`GEO_FIELD_ALPHA`) that the light low stops are tested against. The theme's `fieldAlpha` is the live map's only.
