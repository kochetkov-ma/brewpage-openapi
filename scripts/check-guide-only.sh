#!/usr/bin/env bash
# Succeed quickly only for edits to existing maintainer guides. Any other
# change, dispatch, or unavailable PR comparison takes the full CI path.
set -euo pipefail

full() { echo 'guides_only=false'; exit 0; }

# GitHub checks out a synthetic PR merge. Compare with its base parent,
# not the current main tip or the PR tip's previous commit.
[[ ${GITHUB_EVENT_NAME:-} == pull_request ]] || full
parents=$(git show -s --format=%P HEAD) || full
read -r base head extra <<< "$parents"
[[ -n "$base" && -n "$head" && -z "$extra" ]] || full

changes=$(mktemp)
trap 'rm -f -- "$changes"' EXIT
git diff --name-status -z --no-renames "$base" HEAD -- > "$changes" || full
[[ -s "$changes" ]] || full
edited_guides=()
while IFS= read -r -d '' status; do
  IFS= read -r -d '' path || full
  [[ "$status" == M ]] || full
  allowed=false
  for guide in "$@"; do
    [[ "$path" != "$guide" ]] || allowed=true
  done
  [[ "$allowed" == true && -f "$path" && ! -L "$path" && ! -x "$path" ]] || full
  edited_guides+=("$path")
done < "$changes"
for path in "${edited_guides[@]}"; do
  LC_ALL=C grep -Iq '[^[:space:]]' "$path" || {
    echo "Expected a non-empty text guide: $path" >&2
    exit 1
  }
done

# Markdown permits trailing spaces for hard line breaks.
git -c core.whitespace=-blank-at-eol diff --check "$base" HEAD --
echo 'guides_only=true'
