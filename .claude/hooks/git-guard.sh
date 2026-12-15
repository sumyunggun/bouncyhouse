#!/usr/bin/env bash
# PreToolUse hook for Bash: blocks git commands that rewrite shared history,
# push straight to master, or put attribution into commit messages.
# Exit 2 blocks the tool call and shows stderr to the agent.
set -euo pipefail

cmd=$(jq -r '.tool_input.command // empty')
[ -z "$cmd" ] && exit 0

block() {
  echo "Blocked by .claude/hooks/git-guard.sh: $1" >&2
  exit 2
}

shopt -s nocasematch
git_re='(^|[;&|[:space:]])git[[:space:]]'
[[ $cmd =~ $git_re ]] || exit 0

if [[ $cmd =~ git[[:space:]]+commit[^\;\&\|]*--amend ]]; then
  block "history is never rewritten here. Make a new commit that fixes the mistake instead of amending."
fi
if [[ $cmd =~ git[[:space:]]+rebase ]] && ! [[ $cmd =~ git[[:space:]]+rebase[[:space:]]+--abort ]]; then
  block "history is never rewritten here. Integrate with 'git merge' instead of rebasing."
fi
if [[ $cmd =~ git[[:space:]]+reset[^\;\&\|]*--hard ]]; then
  block "'git reset --hard' discards commits and work. Make a new commit that reverts the change instead (git revert)."
fi
if [[ $cmd =~ git[[:space:]]+(filter-branch|filter-repo) ]]; then
  block "history is never rewritten here."
fi
if [[ $cmd =~ git[[:space:]]+push[^\;\&\|]*([[:space:]]-f([[:space:]]|$)|--force|[[:space:]]\+[^[:space:]]) ]]; then
  block "force-push rewrites remote history. Push a new commit instead."
fi
if [[ $cmd =~ git[[:space:]]+push[^\;\&\|]*[[:space:]:]master([[:space:]]|$) ]]; then
  block "never push to master. Push more_cowbell and open a pull request into master."
fi
if [[ $cmd =~ git[[:space:]]+commit ]] && [[ $cmd =~ (co-authored-by|generated[[:space:]]with|noreply@anthropic) ]]; then
  block "commit messages carry no attribution or tool mentions. Remove the trailer/footer and commit again."
fi

exit 0
