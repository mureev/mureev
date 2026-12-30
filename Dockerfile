# mureev.com — static files in stock nginx. The whole build is two COPYs
# and one chmod; anything more would be a dependency, and we don't do those.

# Pinned minor: builds shouldn't change because Tuesday happened.
# (-slim skips the njs/geoip modules a static site will never load.)
FROM nginx:1.31-alpine-slim@sha256:16e1ee2677b0d3bd86f318c5d92e53e77fd84ee60a51313f712b805367059865

LABEL org.opencontainers.image.title="mureev.com" \
      org.opencontainers.image.description="Personal site of Constantine Mureev — a terminal, hand-rolled" \
      org.opencontainers.image.source="https://github.com/mureev/mureev" \
      org.opencontainers.image.authors="constantine@mureev.com"

# conf first: it changes rarely, content changes often — this order keeps
# the conf layer cached across content edits. conf/ lands in conf.d/:
# default.conf overwrites the stock one in place, and security-headers.inc
# rides along — not *.conf, so nginx reads it only where it's included.
COPY --chmod=644 conf/ /etc/nginx/conf.d/
COPY content /usr/share/nginx/html

# Normalize modes. COPY keeps the build context's permission bits, and a
# file written 0600 (some sync tools do exactly that) is unreadable to
# nginx's unprivileged workers: every path 403s — it happened, Aug 2026.
# `a+rX` = readable by all, executable only where it's a directory. This
# layer is load-bearing, and CI builds from a 0600 checkout to prove it.
RUN chmod -R a+rX /usr/share/nginx/html

EXPOSE 80

# busybox wget ships with alpine (curl doesn't): is nginx actually serving?
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
    CMD wget -q --spider http://127.0.0.1/ || exit 1
