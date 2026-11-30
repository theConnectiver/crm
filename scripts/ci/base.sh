#!/bin/sh
# Prints the revision scripts/ci/affected.ts compares against; never prints an
# empty value, and exits non-zero (with a message) when it cannot find one.
# Pull request (CIRCLE_PULL_REQUEST set, not on dev): the merge base with
# origin/dev, so the whole branch is checked, not only the last push.
# Push to dev: PIPELINE_BASE (pipeline.git.base_revision); when it is empty or
# all zeros (first push), HEAD~1, else the empty tree.
set -eu
if [ "${CIRCLE_BRANCH:-}" != "dev" ] && [ -n "${CIRCLE_PULL_REQUEST:-}" ]; then
  if ! git fetch --quiet origin dev; then
    echo "base.sh: cannot fetch origin/dev" >&2
    exit 1
  fi
  if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
    git fetch --quiet --unshallow origin || {
      echo "base.sh: cannot unshallow the clone" >&2
      exit 1
    }
  fi
  if ! base="$(git merge-base HEAD origin/dev)" || [ -z "$base" ]; then
    echo "base.sh: no merge base between HEAD and origin/dev" >&2
    exit 1
  fi
  printf '%s\n' "$base"
else
  base="${PIPELINE_BASE:-}"
  if [ -n "$base" ] && ! printf '%s' "$base" | grep -qE '^0+$'; then
    printf '%s\n' "$base"
  elif git rev-parse --verify --quiet HEAD~1 >/dev/null; then
    echo HEAD~1
  else
    git hash-object -t tree /dev/null
  fi
fi
