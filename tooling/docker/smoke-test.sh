#!/usr/bin/env bash
set -euo pipefail

base=${1:-http://localhost:3000}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

expect() {
  local wanted=$1 step=$2 method=$3 path=$4 body=${5:-} status
  status=$(curl --silent --show-error --output "$work/body" --write-out '%{http_code}' \
    --cookie "$work/cookies" --cookie-jar "$work/cookies" \
    --header 'content-type: application/json' --header "origin: $base" \
    --request "$method" --data-raw "$body" "$base$path")
  if [[ $status != "$wanted" ]]; then
    echo "$step: expected $wanted, got $status: $(cat "$work/body")" >&2
    exit 1
  fi
  echo "$step: $status"
}

id_of_response() {
  jq --raw-output .id "$work/body"
}

password=$(openssl rand -hex 16)

expect 201 "first sign up" POST /v1/sign-up "{\"name\":\"Smoke Test\",\"email\":\"first@smoke.test\",\"password\":\"$password\"}"
expect 201 "add a client" POST /v1/clients '{"name":"Acme","street":"Rue Neuve 1","postalCode":"1000","city":"Brussels","country":"BE","vatNumber":null,"paymentTermDays":14}'
client=$(id_of_response)
expect 201 "add a project" POST /v1/projects "{\"clientId\":\"$client\",\"name\":\"Website\",\"hourlyRate\":{\"amount\":10000,\"currency\":\"EUR\"}}"
project=$(id_of_response)
expect 201 "log an hour" POST /v1/time-entries "{\"projectId\":\"$project\",\"date\":\"$(date +%F)\",\"duration\":\"1:00\",\"note\":\"Smoke test\"}"
expect 204 "sign out" POST /v1/sign-out
expect 403 "second sign up refused" POST /v1/sign-up "{\"name\":\"Second\",\"email\":\"second@smoke.test\",\"password\":\"$password\"}"
