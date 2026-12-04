### Engineering — LocationService: add and update split into named steps

`LocationService.add` and `update` are now sequences of named steps (validation, type defaults, entity builder, one `apply*` step per field group, and a post-save `propagateUpdate`) instead of two very long methods; the valley-floor and tide-point checks are named too. Validation order and every error message are unchanged, and no behaviour or persistence changes. The code-metrics budget falls by 9 rows.
