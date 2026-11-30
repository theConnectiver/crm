#!/bin/sh
# Prints the revision scripts/ci/affected.ts compares against.
# Pull request (CIRCLE_PULL_REQUEST set, not on dev): the merge base with
# origin/dev, so the whole branch is checked, not only the last push.
# Push to dev: PIPELINE_BASE (pipeline.git.base_revision), else empty
# (affected.ts then falls back to HEAD~1).
set -eu
if [ "${CIRCLE_BRANCH:-}" != "dev" ] && [ -n "${CIRCLE_PULL_REQUEST:-}" ]; then
  git fetch --quiet origin dev
  git merge-base HEAD origin/dev
else
  printf '%s\n' "${PIPELINE_BASE:-}"
fi
