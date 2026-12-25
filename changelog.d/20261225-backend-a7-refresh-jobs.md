### Internal — the refresh jobs are split into smaller methods

The snow state, wildlife comfort and grid cell jobs, the solar-time trigger, the meteor calendar reader and the
region drive time service now do their work in shorter methods. Nothing they do has changed. New tests cover a
failed fetch, a failed write and a short reply.
