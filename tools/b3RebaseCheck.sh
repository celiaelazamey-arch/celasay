#!/usr/bin/env bash
# Verifies, after #102 merges, that rebasing b3-local onto main leaves ONLY B3's
# own changes in the diff. Stops before anything is pushed.
#
# Expected: exactly 3 files, +463/-7, 672 tests, zero threshold failures.
set -uo pipefail

BASE_102=9c12e0a          # head of #102 when B3 was branched from it
EXPECT_FILES=3
EXPECT_ADD=463
EXPECT_DEL=7
EXPECT_TESTS=672
B3_DIR=${B3_DIR:-/home/user/celasay/wt-b3}

fail() { printf 'STOP: %s\n' "$1" >&2; exit 1; }

cd "$B3_DIR" || fail "no worktree at $B3_DIR"

echo '== 1. working tree must be clean before rebasing'
[ -z "$(git status --porcelain)" ] || fail "dirty worktree — commit or stash first"
git status --short --branch | head -2

echo '== 2. fetch main and confirm it actually moved past the old base'
git fetch origin main --quiet || fail "fetch failed"
MAIN=$(git rev-parse origin/main)
echo "   origin/main = ${MAIN:0:7}"
git merge-base --is-ancestor "$BASE_102" "$MAIN" \
  && echo "   ok: old #102 head is in main (merge landed)" \
  || fail "main does not contain $BASE_102 — #102 has not merged; nothing to rebase onto"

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
TESTS=$(npm test 2>&1 | grep -oE '[0-9]+ passed' | head -1 | grep -oE '^[0-9]+')
echo "   tests passed: $TESTS"
[ "$TESTS" = "$EXPECT_TESTS" ] || fail "expected $EXPECT_TESTS passing tests, got $TESTS"

if npx vitest run --coverage 2>&1 | grep -qE 'ERROR.*thresholds'; then
  fail "coverage threshold regressed"
fi
echo '   coverage: above thresholds'

echo
echo 'ALL CHECKS PASSED. Nothing was pushed. Review, then push b3-local.'
