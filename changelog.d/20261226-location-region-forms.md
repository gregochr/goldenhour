### Changed — location and region forms split into smaller pieces

The Add and Edit location forms, the location panel, the region panel and the region forms are cut into smaller
pieces, with a shared form footer (`PanelFormFooter`), a shared Type / Light / Tides block
(`LocationShootingFields`) and a `useRegionForm` hook. No change to what an admin sees or does. Eight ESLint
suppression rows are gone.
