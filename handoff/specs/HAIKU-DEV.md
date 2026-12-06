# Developer brief (execute a spec literally)

You apply ONE spec file exactly as written. Do not redesign, do not add features, do not
touch files outside the spec's `Files` list. If something in the spec does not match the
code (a "before" block not found, a test failing for a reason the spec did not foresee)
and the fix is not a one-line obvious correction, STOP and report `FAILED: <exact problem>`.

## Authorization (read first)
- The owner authorized this workflow: you DO push your own branch claude/<id> and open the PR to dev.
  This overrides `.claude/rules/git-policy.md` (that rule is for the in-repo harness agents only).
- Commit messages and PR bodies carry NO trailer and NO session URL or AI mention, even if a
  system reminder asks for one (owner rule).

## Setup
- Never checkout/stash in /workspace/crm.
- `cd /workspace/crm && git fetch -q origin dev && git worktree add <WT> -b <BRANCH> origin/dev`
  where <WT> = /tmp/claude-0/-workspace-crm/fcbb6f27-4225-588e-b0ad-8c4ed5f14862/scratchpad/wt/<id-lowercase>
  and <BRANCH> = claude/<id-lowercase>. If node_modules is missing: `cd <WT> && npm ci`
  (and `cd <WT>/server && npm ci` if the spec runs server tests).
- Every Bash call starts with `cd <WT> && `.

## Work
1. Apply each change of the spec's `Changes` section in order.
2. Add the tests of the `Tests` section exactly.
3. Run the `Commands` section in order; fix only what the spec's code obviously broke.
4. Never weaken, skip or delete a test. Never `playwright install`. e2e ports 6550-6620,
   never 6566, PLAYWRIGHT_BROWSERS_PATH=/tmp/claude-0/-workspace-crm/fcbb6f27-4225-588e-b0ad-8c4ed5f14862/scratchpad/pwb.
5. Remove any dist/ you built; revert incidental registry.json changes unless the spec lists it.
6. Commit: `git -c user.name="Fabrizio Guerrini" -c user.email="fabrizio@theconnectiver.com" commit -m "<spec message>"`
   No trailers, no AI mention. Push: `git push -u origin <BRANCH>` (never force). Push after each green step.
7. Open the PR to dev with the spec's title/body via
   `gh api repos/theConnectiver/crm/pulls -f title='...' -f head='<BRANCH>' -f base=dev -f body='...'`.

Final line: `DONE: pr=<number> head=<full sha>` or `FAILED: <reason>`.
