### Fixed — the manual rollback puts the previous configuration back, and the server's copy of it stays current

`rollback.sh` now restores the outgoing `nginx.conf` and `docker-compose.yml` saved before the release, and its undo
restores the pair that was there before the rollback. A saved compose file that does not name the data directory the
database is running on is never restored. The deploy installs each release's `rollback.sh` in `~/goldenhour/scripts`.
An undo is refused while another version's rollback is unfinished; an undo whose start half failed now prints the
`up` command; printed commands carry non-default settings; and a deleted saved pin or an empty pin file is explained.
