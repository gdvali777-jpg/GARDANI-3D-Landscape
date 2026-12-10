#!/usr/bin/env bash
# One place to read why a refresh finished the way it did.
set -euo pipefail

fail=0
if [ "${MERGE:-}" = "success" ]; then
  msg="Published ${PR:-the inventory pull request} (${SHA:-}). Pages deploy succeeded."
elif [ "${SMOKE:-}" = "failure" ]; then
  msg="UI smoke failed on ${SHA:-the inventory commit}. The catalog was not merged."
  fail=1
elif [ "${MERGE:-}" = "failure" ]; then
  msg="UI smoke passed on ${SHA:-the inventory commit} but the merge or Pages deploy failed for ${PR:-the pull request}."
  fail=1
elif [ "${REFRESH:-}" = "failure" ]; then
  msg="${NOTE:-The refresh job failed before a pull request was merged.}"
  fail=1
elif [ "${CHANGED:-}" = "true" ]; then
  msg="The catalog change on ${SHA:-unknown} did not merge (smoke ${SMOKE:-skipped}, merge ${MERGE:-skipped})."
  fail=1
else
  msg="${NOTE:-Refresh finished with no catalog change.}"
fi

{
  echo "## Gardani inventory refresh"
  echo
  echo "$msg"
  if [ -n "${SCHEDULE:-}" ]; then
    echo
    echo "Schedule: \`$SCHEDULE\`"
  fi
  echo
  echo "- Refresh job: ${REFRESH:-unknown}"
  echo "- UI smoke: ${SMOKE:-skipped}"
  echo "- Merge and deploy: ${MERGE:-skipped}"
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"

echo "$msg"
if [ "$fail" = 1 ]; then
  echo "::error title=Gardani inventory refresh::$msg"
  exit 1
fi
