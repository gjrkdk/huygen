#!/usr/bin/env bash
# Criterion 2: every variable the guide names is in the README table and in .env.example.
# Run from the repository root.
set -u
for v in $(grep -oE '\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b' docs/self-hosting.md | sort -u); do
  readme=$(grep -c "\`$v\`" README.md)
  env=$(grep -cE "^(# ?)?$v=" .env.example)
  printf "%s README_table=%s env_example=%s\n" "$v" "$([ "$readme" -gt 0 ] && echo yes || echo NO)" "$([ "$env" -gt 0 ] && echo yes || echo NO)"
done
