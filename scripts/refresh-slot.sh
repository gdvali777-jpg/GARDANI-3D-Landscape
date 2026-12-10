#!/usr/bin/env bash
# Backup slots no-op when this 10:00 or 22:00 Tbilisi window already succeeded.
# If the run list cannot be read, refresh anyway. A missed catalog read is
# worse than a second read. Manual runs do not call this script.
set -euo pipefail

: "${GH_REPO:?}"
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
current=${GITHUB_RUN_ID:-}

write_decision() {
  {
    echo "skip=$1"
    echo "note=$2"
  } >> "${GITHUB_OUTPUT:-/dev/stdout}"
}

if ! runs=$(gh run list --repo "$GH_REPO" --workflow=refresh-inventory.yml --limit 40 \
  --json databaseId,createdAt,conclusion,htmlUrl,event,status); then
  echo "Could not list earlier refresh runs. This slot will refresh."
  write_decision false "Could not list earlier refresh runs, so this slot refreshed anyway."
  exit 0
fi

if ! printf '%s' "$runs" | node scripts/refresh-slot.mjs --now "$now" --current "$current"; then
  echo "Slot check failed. This slot will refresh."
  write_decision false "Slot check failed, so this slot refreshed anyway."
fi
