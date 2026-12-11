#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cases="$root/packages/domain/src/billing/e-invoice-xml"
cache="$root/.cache/e-invoice-validation"
reports="$cache/reports"

validator_url="https://github.com/itplr-kosit/validator/releases/download/v1.6.3/validator-1.6.3-standalone.jar"
validator_sha256="799e64befca97d4080e03608c80b85dd5a5ecc5f4ae4f35d1116ec2855b9a7c9"
peppol_url="https://github.com/itplr-kosit/validator-configuration-bis/releases/download/release-3.0.21/validation-configuration-bis-3.0.21.zip"
peppol_sha256="399395de5f6240a76ccc5751e4ee9dd329e37f5f7cfe4ee5c93188294ce8cd68"
xrechnung_url="https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/download/v2026-08-31/xrechnung-3.0.2-validator-configuration-2026-08-31.zip"
xrechnung_sha256="2530cd107c414511c5d0462ec10f886910395abfca820db82e83d70bf01221a8"

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d " " -f 1; else shasum -a 256 "$1" | cut -d " " -f 1; fi
}

download() {
  local url="$1" sha256="$2" file="$cache/$(basename "$1")"
  if [ ! -f "$file" ]; then
    curl --fail --silent --show-error --location --output "$file.part" "$url"
    mv "$file.part" "$file"
  fi
  local actual
  actual="$(sha256_of "$file")"
  if [ "$actual" != "$sha256" ]; then
    rm -f "$file"
    echo "Checksum mismatch for $url: expected $sha256, got $actual" >&2
    exit 1
  fi
  echo "$file"
}

unpacked() {
  local archive="$1" directory="${1%.zip}"
  if [ ! -d "$directory" ]; then
    unzip -q "$archive" -d "$directory.part"
    mv "$directory.part" "$directory"
  fi
  echo "$directory"
}

command -v java >/dev/null || { echo "The validator needs Java 17 or later on the PATH" >&2; exit 1; }

mkdir -p "$cache"
rm -rf "$reports"
mkdir -p "$reports"

validator="$(download "$validator_url" "$validator_sha256")"
peppol="$(unpacked "$(download "$peppol_url" "$peppol_sha256")")"
xrechnung="$(unpacked "$(download "$xrechnung_url" "$xrechnung_sha256")")"

peppol_cases=()
xrechnung_cases=()
for file in "$cases"/*.xml; do
  case "$(basename "$file")" in
    xrechnung-*) xrechnung_cases+=("$file") ;;
    *) peppol_cases+=("$file") ;;
  esac
done

validate() {
  local configuration="$1"
  shift
  java -jar "$validator" --scenarios "$configuration/scenarios.xml" --repository "$configuration" --output-directory "$reports" "$@"
}

matched_scenario() {
  local report="$reports/$(basename "${1%.xml}")-report.xml"
  grep -o "<s:name>$2" "$report" >/dev/null || { echo "$1 was not validated as $2" >&2; return 1; }
}

status=0
validate "$peppol" "${peppol_cases[@]}" || status=1
validate "$xrechnung" "${xrechnung_cases[@]}" || status=1
for file in "${peppol_cases[@]}"; do matched_scenario "$file" "Peppol Billing BIS 3" || status=1; done
for file in "${xrechnung_cases[@]}"; do matched_scenario "$file" "EN16931 XRechnung (UBL" || status=1; done

if [ "$status" -ne 0 ]; then
  echo "E-invoice validation failed; the reports are in $reports" >&2
fi
exit "$status"
