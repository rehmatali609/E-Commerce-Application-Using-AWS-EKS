#!/bin/bash
# Creates the database user for the ratings service.
# The password comes from the RATINGS_DB_PASSWORD environment variable
# (a Kubernetes Secret in the cluster). The old value stays as the default
# so docker compose keeps working without extra configuration.
# This file is sourced by the official MySQL entrypoint during first start.
RATINGS_DB_PASSWORD="${RATINGS_DB_PASSWORD:-iloveit}"

RATINGS_SQL="CREATE USER IF NOT EXISTS 'ratings'@'%' IDENTIFIED BY '${RATINGS_DB_PASSWORD}';
GRANT ALL ON ratings.* TO 'ratings'@'%';
FLUSH PRIVILEGES;"

if declare -F docker_process_sql > /dev/null; then
    # helper provided by the current official entrypoint
    echo "$RATINGS_SQL" | docker_process_sql
else
    # older entrypoints: talk to the temporary init server over its socket
    echo "$RATINGS_SQL" | mysql --protocol=socket -uroot ${MYSQL_ROOT_PASSWORD:+-p"$MYSQL_ROOT_PASSWORD"}
fi
