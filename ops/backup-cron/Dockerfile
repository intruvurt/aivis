# Nightly Postgres backup job for Railway (cron service).
# PG_MAJOR must match the production server's major version, or pg_dump
# refuses to dump a newer server. Production is Postgres 18 (16 Dec 2026).
ARG PG_MAJOR=18
FROM postgres:${PG_MAJOR}-alpine
RUN apk add --no-cache aws-cli bash coreutils
COPY ops/backup-cron/backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh
ENTRYPOINT ["/usr/local/bin/backup.sh"]
