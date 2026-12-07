#!/usr/bin/env bash
# Verifies, after #102 merges, that rebasing b3-local onto main leaves ONLY B3's
# own changes in the diff. Stops before anything is pushed.
#
# Fixed by B3 itself, and checkable without guessing:
#   exactly 3 files — vitest.config.mts, tests/repoConsistency.test.ts,
#   tests/appShell.test.tsx — at +463/-7, zero threshold failures.
#
# NOT fixed, and deliberately not defaulted:
#   the number of passing tests. B3 adds 17 of its own, and it was branched
#   before #102's last two commits. Whatever this number is, it is measured
#   after the rebase — so it must be supplied at that moment:
#
#       EXPECTED_TESTS=<measured> tools/b3RebaseCheck.sh
#
# A baked-in 672 was the problem, not the solution: it had been measured on an
# older tree and would either fail a correct rebase or, worse, pass a wrong one
# if someone "fixed" it by typing whatever the run printed.
set -uo pipefail

fail() { printf 'STOP: %s\n' "$1" >&2; exit 1; }

# Read the base from the environment rather than hard-coding it. The old value
# (9c12e0a) stopped being the merge base the moment #102 gained commits, and a
# stale base makes step 2 pass for the wrong reason or fail for a good one.
BASE_102=${BASE_102:-}
if [ -z "$BASE_102" ]; then
  fail "BASE_102 is not set. Pass the head of #102 as merged: BASE_102=<sha> $0"
fi
git rev-parse --verify --quiet "${BASE_102}^{commit}" >/dev/null 2>&1 \
  || fail "BASE_102=$BASE_102 is not a commit known to this repository"

EXPECTED_TESTS=${EXPECTED_TESTS:-}
if ! printf '%s' "$EXPECTED_TESTS" | grep -Eq '^[0-9]+$'; then
  fail "EXPECTED_TESTS is not a positive integer (got '${EXPECTED_TESTS}').
       Measure the suite after the rebase and pass the result:
         EXPECTED_TESTS=<n> $0
       This refusal is the point: a number typed before measuring is a guess,
       and a guard that accepts guesses is not a guard."
fi

EXPECT_FILES=3
EXPECT_ADD=463
EXPECT_DEL=7
B3_DIR=${B3_DIR:-/home/user/celasay/wt-b3}

cd "$B3_DIR" || fail "no worktree at $B3_DIR"

echo '== 1. working tree must be clean before rebasing'
[ -z "$(git status --porcelain)" ] || fail "dirty worktree — commit or stash first"
git status --short --branch | head -2

echo '== 2. fetch main and confirm #102 is actually in it'
git fetch origin main --quiet || fail "fetch failed"
MAIN=$(git rev-parse origin/main)
echo "   origin/main = ${MAIN:0:7}"
git merge-base --is-ancestor "$BASE_102" "$MAIN" \
  && echo "   ok: #102's head $BASE_102 is in main (merge landed)" \
  || fail "main does not contain $BASE_102 — #102 has not merged, or this is not the merged head; nothing to rebase onto"

# A base that is not on the branch being rebased is a typo, not a merge.
git merge-base --is-ancestor "$BASE_102" b3-local \
  || fail "$BASE_102 is not an ancestor of b3-local — that is not the branch point B3 was built on"

echo '== 3. rebase b3-local onto main'
git rebase --onto "$MAIN" "$BASE_102" b3-local || fail "rebase conflicted — resolve by hand, do not push"

echo '== 4. the diff must contain B3 only'
FILES=$(git diff --name-only "$MAIN"..HEAD | sort)
echo "$FILES" | sed 's/^/   /'
COUNT=$(printf '%s\n' "$FILES" | grep -c .)
[ "$COUNT" -eq "$EXPECT_FILES" ] || fail "expected $EXPECT_FILES files, found $COUNT"
for f in vitest.config.mts tests/repoConsistency.test.ts tests/appShell.test.tsx; do
  printf '%s\n' "$FILES" | grep -qx "$f" || fail "missing expected file: $f"
done
printf '%s\n' "$FILES" | grep -vqE '^(vitest\.config\.mts|tests/(repoConsistency|appShell)\.test\.tsx?)$' \
  && fail "diff contains files outside B3's scope"

STAT=$(git diff --shortstat "$MAIN"..HEAD)
echo "   $STAT"
ADD=$(git diff --numstat "$MAIN"..HEAD | awk '{s+=$1} END {print s}')
DEL=$(git diff --numstat "$MAIN"..HEAD | awk '{s+=$2} END {print s}')
[ "$ADD" -eq "$EXPECT_ADD" ] || fail "expected +$EXPECT_ADD, got +$ADD"
[ "$DEL" -eq "$EXPECT_DEL" ] || fail "expected -$EXPECT_DEL, got -$DEL"

echo '== 5. the suite must still be green'
# The first run states the measurement so the operator can re-run with it.
# The second run enforces it. Skipping the first is allowed; skipping the
# second is not — there is no default, and no path through this script that
# compares the suite against a number nobody measured.
TEST_OUTPUT=$(npm test 2>&1) || fail "npm test failed — the tree is not green, thresholds or assertions"
# Vitest prints TWO "N passed" lines: test files first, then tests. Taking the
# first reads the file count as the test count — it reported 55 on a run of 675,
# which is the kind of number a guard must never mistake for a measurement.
TESTS=$(printf '%s\n' "$TEST_OUTPUT" | grep -oE '[0-9]+ passed' | tail -1 | grep -oE '^[0-9]+')
[ -n "$TESTS" ] || fail "could not read a pass count from npm test — refusing to compare against nothing"
echo "   tests passed: $TESTS"
echo "   expected     : $EXPECTED_TESTS"
[ "$TESTS" = "$EXPECTED_TESTS" ] || fail "expected $EXPECTED_TESTS passing tests, got $TESTS — if the tree is correct, re-run with EXPECTED_TESTS=$TESTS"

if npx vitest run --coverage 2>&1 | grep -qE 'ERROR.*thresholds'; then
  fail "coverage threshold regressed"
fi
echo '   coverage: above thresholds'

echo
echo
echo "ALL CHECKS PASSED. Nothing was pushed. Review, then push b3-local."
echo "Record the verified pair for the next run:"
echo "   BASE_102=${BASE_102:0:7} EXPECTED_TESTS=$EXPECTED_TESTS" 
