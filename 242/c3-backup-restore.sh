#!/bin/sh
# Criterion 3 run: the guide's pg_dump and pg_restore commands, run against the local
# Postgres 18 of the app (the compose wrapper "docker compose exec -T postgres" is not run: no Docker here).
set -e
: "${PGPASSWORD:?set the password of the huygen role}"; export PGPASSWORD
B=/usr/lib/postgresql/18/bin
H="-h localhost -p ${PGPORT:-5432} --username=huygen"
$B/psql $H -d postgres -c "drop database if exists huygen_restored" -c "create database huygen_restored" >/dev/null
$B/psql $H -d huygen -c "delete from workspaces where company_name ilike '%marker%'" >/dev/null
$B/psql $H -d huygen -c "insert into workspaces (company_name) values ('Marker before backup')" >/dev/null
$B/pg_dump $H --dbname=huygen --format=custom > huygen.dump
echo "dump bytes: $(wc -c < huygen.dump)"
$B/psql $H -d huygen -c "insert into workspaces (company_name) values ('Marker after backup')" >/dev/null
$B/pg_restore $H --dbname=huygen_restored --clean --if-exists --no-owner < huygen.dump
echo "restore into fresh database: exit 0"
echo "restored markers:"; $B/psql $H -d huygen_restored -At -c "select company_name from workspaces where company_name ilike '%marker%' order by 1"
$B/psql $H -d huygen_restored -c "insert into workspaces (company_name) values ('Later marker')" >/dev/null
$B/pg_restore $H --dbname=huygen_restored --clean --if-exists --no-owner < huygen.dump
echo "in-place restore over the same database: exit 0"
echo "markers after in-place restore:"; $B/psql $H -d huygen_restored -At -c "select company_name from workspaces where company_name ilike '%marker%' order by 1"
