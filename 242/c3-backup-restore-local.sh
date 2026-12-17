#!/usr/bin/env bash
# Criterion 3, the part that runs without Docker: the pg_dump and pg_restore commands of the guide,
# minus the `docker compose exec -T postgres` wrapper, against a local Postgres 18 with a marker table.
# Not run here: `docker compose` itself (Docker is not installed on the verifier machine).
set -u
W=$(mktemp -d)
B=/usr/lib/postgresql/18/bin
PORT=$(python3 -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1]);s.close()")
$B/initdb -D "$W/data" -U huygen --auth=trust -E UTF8 >/dev/null 2>&1
$B/pg_ctl -D "$W/data" -o "-p $PORT -k $W" -l "$W/pg.log" -w start >/dev/null
export PGHOST=$W PGPORT=$PORT
psql -U huygen -d postgres -qc "create database huygen"
psql -U huygen -d huygen -qc "create table marker(note text); insert into marker values ('Marker before backup');"
pg_dump --username=huygen --dbname=huygen --format=custom > "$W/huygen.dump"; echo "dump exit $? bytes $(stat -c%s "$W/huygen.dump")"
psql -U huygen -d postgres -qc "create database fresh"
pg_restore --username=huygen --dbname=fresh --clean --if-exists --no-owner < "$W/huygen.dump"; echo "restore into fresh database: exit $?"
pg_restore --username=huygen --dbname=huygen --clean --if-exists --no-owner < "$W/huygen.dump"; echo "in-place restore over the same database: exit $?"
echo "marker in huygen:"; psql -U huygen -d huygen -tAc "select note from marker"
echo "marker in fresh:"; psql -U huygen -d fresh -tAc "select note from marker"
$B/pg_ctl -D "$W/data" -m fast stop >/dev/null
rm -rf "$W"
