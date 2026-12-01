#!/usr/bin/env bash
set -euo pipefail

API="https://git.mutualzz.com/api/v1/repos/mutualzz/mutualzz"
RUN_URL="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"

case "$1" in
  pending) STATE="pending"; DESCRIPTION="Running on GitHub" ;;
  success) STATE="success"; DESCRIPTION="Passed on GitHub" ;;
  cancelled) STATE="warning"; DESCRIPTION="Cancelled on GitHub" ;;
  *) STATE="failure"; DESCRIPTION="Failed on GitHub" ;;
esac

jq -n --arg state "$STATE" --arg description "$DESCRIPTION" --arg url "$RUN_URL" \
  '{context: "GitHub CI", state: $state, description: $description, target_url: $url}' \
  | curl -sf --max-time 30 --retry 3 -X POST "$API/statuses/$GITHUB_SHA" \
    -H "Authorization: token ${OFFICIAL_TOKEN}" -H "Content-Type: application/json" -d @- >/dev/null \
  || echo "::warning::Could not report the status to Forgejo"
