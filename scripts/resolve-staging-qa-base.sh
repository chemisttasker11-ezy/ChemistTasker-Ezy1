#!/usr/bin/env bash
# Resolve the exact staging comparison before running a nested QA container.
set -euo pipefail

fail() { echo "Staging QA comparison base: $*" >&2; exit 1; }
event_name="${1:-}"
previous_push="${2:-}"
manual_base="${3:-}"
head="$(git rev-parse --verify HEAD^{commit})" || fail 'HEAD is unavailable.'
[[ "$(git rev-parse --is-shallow-repository)" == false ]] || fail 'Full Git history is required.'

case "$event_name" in
  push)
    base="$previous_push"
    [[ "$base" =~ ^[0-9a-fA-F]{40}$ && ! "$base" =~ ^0+$ ]] || fail 'Push requires the nonzero previous commit SHA.'
    ;;
  workflow_dispatch)
    if [[ -n "$manual_base" ]]; then
      base="$manual_base"
      [[ "$base" =~ ^[0-9a-fA-F]{40}$ && ! "$base" =~ ^0+$ ]] || fail 'Manual base must be a nonzero full commit SHA.'
    else
      base="$(git merge-base HEAD refs/remotes/origin/main)" || fail 'Cannot resolve the main-branch comparison. Supply an explicit base SHA.'
    fi
    ;;
  *) fail 'Unsupported trigger.' ;;
esac

resolved="$(git rev-parse --verify "${base}^{commit}")" || fail 'Comparison commit is unavailable.'
[[ "$resolved" != "$head" ]] || fail 'Comparison equals HEAD; supply an earlier comparison commit.'
git merge-base --is-ancestor "$resolved" "$head" || fail 'Comparison is not an ancestor of HEAD.'
printf '%s\n' "$resolved"
