### Chore — drop the retired Map colours column

`app_user.map_colour_scale` is dropped (V235). Fell F3a removed the Map colours setting and unmapped the
column but kept it for one release so 2.44.5 could be rolled back from; that release has shipped, so the
column goes.
