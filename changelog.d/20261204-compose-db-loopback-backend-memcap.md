### Fixed — production compose: Postgres bound to loopback, backend memory capped

`docker-compose.yml` published `goldenhour-db` as `5432:5432`, which put Postgres on every host interface and
so on the whole LAN. Nothing needs that: the scripts use `docker exec goldenhour-db psql/pg_dump` and the
backend reaches the database over the compose network. The port is now `127.0.0.1:5432:5432`, so on-host
tools and an SSH tunnel still work. `goldenhour-backend` also had no memory limit, so the JVM's default max
heap was 25% of the 16 GB host (about 3.9 GB) and it could grow to starve the other containers. It now has
`mem_limit: 2g` (measured steady-state RSS is about 940 MB) and `-XX:MaxRAMPercentage=70` so the heap is
sized against that cap. `composeHardening.test.js` pins both.
