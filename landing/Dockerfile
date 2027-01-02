FROM nginx:alpine
RUN rm -rf /usr/share/nginx/html/*
COPY index.html /usr/share/nginx/html/
COPY faq.html /usr/share/nginx/html/
COPY privacy.html /usr/share/nginx/html/
COPY terms.html /usr/share/nginx/html/
COPY acknowledgements.html /usr/share/nginx/html/
COPY how-its-built.html /usr/share/nginx/html/
COPY engineering.html /usr/share/nginx/html/
COPY field.html /usr/share/nginx/html/
COPY guide/ /usr/share/nginx/html/guide/
COPY photocast.css /usr/share/nginx/html/
COPY home.css /usr/share/nginx/html/
COPY viewer.js /usr/share/nginx/html/
COPY home.js /usr/share/nginx/html/
COPY engineering.js /usr/share/nginx/html/
COPY shot-ahead.webp /usr/share/nginx/html/
COPY map-phone.webp /usr/share/nginx/html/
COPY map-phone-light.webp /usr/share/nginx/html/
COPY field-map.webp /usr/share/nginx/html/
COPY field-decide.webp /usr/share/nginx/html/
COPY field-steel-rigg.webp /usr/share/nginx/html/
COPY field-hauxley-ask.webp /usr/share/nginx/html/
COPY field-hauxley-map.webp /usr/share/nginx/html/
COPY field-hauxley-camera.webp /usr/share/nginx/html/
COPY field-hauxley.webp /usr/share/nginx/html/
COPY engineering-sky-eval-chart.webp /usr/share/nginx/html/
COPY favicon.svg /usr/share/nginx/html/
COPY favicon.png /usr/share/nginx/html/
COPY apple-touch-icon.png /usr/share/nginx/html/
COPY nginx.conf /etc/nginx/nginx.conf
COPY security-headers.conf /etc/nginx/security-headers.conf
# Cloudflare and browsers cache css/js/images for 30 days under fixed URLs (nginx.conf), so a
# changed file would never be re-fetched. Give every asset a content-fingerprinted URL: rewrite each
# exact quoted reference "file" in the pages to "file?v=<10 hex of sha256>". The source HTML keeps plain
# URLs, so local previews are unaffected; the plain paths are still served, bytes unchanged.
# A root page may also show a guide screenshot (the home page does), so guide/shots/ is in this list;
# a reference this loop misses keeps its old cached bytes for 30 days.
RUN cd /usr/share/nginx/html && \
    for f in *.css *.js *.webp *.png *.svg guide/shots/*.webp; do \
        [ -f "$f" ] || continue; \
        h=$(sha256sum "$f" | cut -c1-10); \
        e=$(printf '%s' "$f" | sed 's/[.]/\\./g'); \
        sed -i "s|\"$e\"|\"$f?v=$h\"|g" *.html; \
    done
# The guide pages live one level down: fingerprint their own assets (guide.css, guide.js, guide-search.js,
# shots/*.webp) and the parent assets they reference as "../file". Same exact-quoted-reference rewrite.
RUN cd /usr/share/nginx/html/guide && \
    for f in *.css *.js shots/*.webp ../photocast.css ../favicon.png; do \
        [ -f "$f" ] || continue; \
        h=$(sha256sum "$f" | cut -c1-10); \
        e=$(printf '%s' "$f" | sed 's/[.]/\\./g'); \
        sed -i "s|\"$e\"|\"$f?v=$h\"|g" *.html; \
    done

# Run as the image's unprivileged nginx user. nginx.conf has no `pid` line, so nginx writes the built-in
# /run/nginx.pid and deletes it on stop, which needs it to own the directory. It creates its temporary
# directories in /var/cache/nginx. The base image leaves both directories to root.
# COPY keeps the modes of the checkout, and a strict umask on the host would leave the config and the pages
# owner-only, so both are made readable. Port 80: see `sysctls` in docker-compose.yml.
RUN chmod 644 /etc/nginx/nginx.conf /etc/nginx/security-headers.conf \
    && chmod -R a+rX /usr/share/nginx/html \
    && chown nginx:nginx /run /var/cache/nginx
USER nginx

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
