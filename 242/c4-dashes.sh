#!/usr/bin/env bash
# Criterion 4: no en dash (U+2013) or em dash (U+2014) in the changed files or in the added lines.
# Run from the repository root.
set -u
for f in docs/self-hosting.md README.md .env.example; do
  printf "%s lines with dash: %s\n" "$f" "$(grep -cP '\x{2013}|\x{2014}' "$f")"
done
printf "added lines vs origin/main with dash: %s\n" "$(git diff origin/main -- docs/self-hosting.md README.md .env.example compose.yaml | grep '^+' | grep -cP '\x{2013}|\x{2014}')"
