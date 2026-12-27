### Performance — API replies stay compressed behind a proxy, and the almanac is fetched once at load

- `nginx.conf` now sets `gzip_proxied any`: a request carrying `Via` (Cloudflare) was answered uncompressed, and the
  backend never compresses the ETag-revalidated reads itself.
- While a Met Office warning was live, `/api/almanac` was fetched twice at load. The first request now waits for the
  first warnings read to answer or fail, for at most 3 seconds; later changes to the warnings still refetch.
- On a phone, pressing the "Further ahead" jump before the dates had arrived left the section 40px off the top once they
  did. The filter chips' row is now held while loading.
