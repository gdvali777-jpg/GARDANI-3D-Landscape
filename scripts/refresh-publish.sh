#!/usr/bin/env bash
# Open the inventory pull request, and, after UI smoke has passed on that
# exact commit, record the status, squash-merge, and start the Pages deploy.
# The create-status response has state and context, and no commit SHA.
# Merge only after this run's success is read back from the commit.
set -euo pipefail

write_out() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf '%s\n' "$1" >> "$GITHUB_OUTPUT"
  else
    printf '%s\n' "$1"
  fi
}

open_pr() {
  if git diff --quiet -- public/data/apartments.json; then
    echo "No changes in Bitrix."
    write_out "changed=false"
    exit 0
  fi
  extra=$(git status --porcelain | grep -v 'public/data/apartments.json$' || true)
  if [ -n "$extra" ]; then
    echo "Refusing to publish because files other than public/data/apartments.json changed:"
    echo "$extra"
    exit 1
  fi
  stamp=$(TZ=Asia/Tbilisi date +%Y-%m-%d-%H%M%S)
  branch="inventory/${stamp}"
  git config user.name "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git checkout -b "$branch"
  git add public/data/apartments.json
  git commit -m "Refresh Gardani inventory from Bitrix (${stamp:0:10})"
  git push -u origin "$branch"
  sha=$(git rev-parse HEAD)
  url=$(gh pr create --base main --head "$branch" \
    --title "Refresh Gardani inventory from Bitrix" \
    --body "Automated inventory refresh. The only file in this pull request is \`public/data/apartments.json\`. UI smoke runs in this workflow on \`$sha\` before merge.")
  echo "Opened $url on $sha"
  write_out "changed=true"
  write_out "branch=$branch"
  write_out "pr=$url"
  write_out "sha=$sha"
}

finish_pr() {
  if [ "${SMOKE_PASSED:-}" != "1" ] \
    || [ -z "${SMOKE_SHA:-}" ] \
    || [ -z "${EXPECTED_SHA:-}" ] \
    || [ "$SMOKE_SHA" != "$EXPECTED_SHA" ] \
    || [ -z "${SMOKE_RUN_URL:-}" ]; then
    echo "Refusing to record UI smoke. passed=${SMOKE_PASSED:-} smoke=${SMOKE_SHA:-} expected=${EXPECTED_SHA:-} url=${SMOKE_RUN_URL:-}"
    exit 1
  fi
  : "${PR_URL:?}"
  : "${GH_REPO:?}"
  posted=$(gh api --method POST "repos/${GH_REPO}/statuses/${EXPECTED_SHA}" \
    -f state=success \
    -f context='UI smoke' \
    -f target_url="$SMOKE_RUN_URL" \
    -f description="UI smoke passed on ${EXPECTED_SHA}" \
    --jq '.state + " " + .context')
  echo "Recorded commit status: $posted"
  case "$posted" in
    "success UI smoke") ;;
    *)
      echo "Commit status was not recorded as UI smoke success for $EXPECTED_SHA"
      exit 1
      ;;
  esac
  # The create response cannot prove which commit was marked. Read it back.
  recorded=$(gh api "repos/${GH_REPO}/commits/${EXPECTED_SHA}/statuses" \
    --jq "[.[] | select(.context == \"UI smoke\" and .state == \"success\" and .target_url == \"$SMOKE_RUN_URL\")] | length")
  if [ "${recorded:-0}" -lt 1 ]; then
    echo "UI smoke success for this run was not found on $EXPECTED_SHA"
    exit 1
  fi
  number="${PR_URL##*/}"
  # Retry the merge. A status that was just posted can take a moment to count.
  # The result is read from the pull request, not from the merge response.
  merged="false"
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
    gh api --method PUT "repos/${GH_REPO}/pulls/${number}/merge" \
      -f merge_method=squash \
      -f commit_title="Refresh Gardani inventory from Bitrix" \
      -f commit_message="Automated inventory refresh. The only file is public/data/apartments.json." \
      >/dev/null 2>&1 || true
    merged=$(gh api "repos/${GH_REPO}/pulls/${number}" --jq .merged)
    if [ "$merged" = "true" ]; then
      break
    fi
    sleep 5
  done
  if [ "$merged" != "true" ]; then
    echo "UI smoke passed on $EXPECTED_SHA but $PR_URL did not merge."
    exit 1
  fi
  merge_sha=$(gh api "repos/${GH_REPO}/pulls/${number}" --jq .merge_commit_sha)
  if [ -z "$merge_sha" ] || [ "$merge_sha" = "null" ]; then
    echo "Merged $PR_URL but the merge commit is missing."
    exit 1
  fi
  echo "Merged $PR_URL as $merge_sha"
  branch=$(gh api "repos/${GH_REPO}/pulls/${number}" --jq .head.ref)
  gh api --method DELETE "repos/${GH_REPO}/git/refs/heads/${branch}" || true
  # A merge made with the workflow token does not start other workflows.
  prev=$(gh run list --repo "$GH_REPO" --workflow=pages.yml --limit 1 --json databaseId --jq '.[0].databaseId // 0')
  gh workflow run pages.yml --repo "$GH_REPO" --ref main
  deploy=""
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    deploy=$(gh run list --repo "$GH_REPO" --workflow=pages.yml --event workflow_dispatch --limit 5 \
      --json databaseId,headSha --jq "map(select(.databaseId != ${prev:-0} and .headSha == \"$merge_sha\"))[0].databaseId")
    if [ -n "$deploy" ] && [ "$deploy" != "null" ]; then
      break
    fi
    sleep 3
  done
  if [ -z "$deploy" ] || [ "$deploy" = "null" ]; then
    echo "Pages deploy did not start for $merge_sha"
    exit 1
  fi
  echo "Waiting for Pages deploy $deploy"
  conclusion=""
  for _ in $(seq 1 40); do
    conclusion=$(gh run view "$deploy" --repo "$GH_REPO" --json status,conclusion --jq 'if .status == "completed" then .conclusion else "" end' || true)
    if [ -n "$conclusion" ]; then
      break
    fi
    sleep 10
  done
  if [ "$conclusion" != "success" ]; then
    echo "Pages deploy $deploy finished as ${conclusion:-incomplete}"
    exit 1
  fi
  echo "Pages deploy $deploy published $merge_sha"
}

cmd="${1:-}"
case "$cmd" in
  open) open_pr ;;
  finish) finish_pr ;;
  *)
    echo "usage: refresh-publish.sh open|finish" >&2
    exit 2
    ;;
esac
