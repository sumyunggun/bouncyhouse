#!/usr/bin/env bash
# Fails when any commit message in BASE..HEAD carries an attribution
# trailer or a generated-by marker. Commit messages in this repo are a
# plain summary of the change, nothing else.
#
# Usage: scripts/check-commit-messages.sh <base-sha> <head-sha>
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <base-sha> <head-sha>" >&2
  exit 2
fi

base="$1"
head="$2"
pattern='co-authored-by|generated with|noreply@anthropic'

offenders=()
while read -r sha; do
  [ -n "$sha" ] || continue
  if grep -qiE "$pattern" <<<"$(git log -1 --format=%B "$sha")"; then
    offenders+=("$sha")
  fi
done < <(git rev-list "$base..$head")

if [ "${#offenders[@]}" -eq 0 ]; then
  echo "Commit messages in $base..$head are clean."
  exit 0
fi

for sha in "${offenders[@]}"; do
  subject="$(git log -1 --format=%s "$sha")"
  matches="$(git log -1 --format=%B "$sha" | grep -iE "$pattern" | paste -sd ';' -)"
  echo "::error title=Commit message policy::${sha:0:7} \"${subject}\" contains: ${matches}"
done

cat <<'EOF'

Commit messages must be a plain summary of the change: no Co-Authored-By
trailers, no "Generated with" lines, no tool or AI attribution.

History is never rewritten in this repo, so do not amend or force-push.
To fix:
  1. Squash-merge this PR and write a clean commit message for the
     squash commit (remove the offending lines in the merge dialog).
  2. Fix whatever produced the message (agent instructions, commit
     template, or hook) so the next commit is clean.
EOF
exit 1
