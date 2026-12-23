#!/usr/bin/env bash
#
# runbooks/pr293-merge-gate.sh
# ───────────────────────────────────────────────────────────────────────────
# Fail-closed merge-gate runbook لـ celasay PR #293 (docs/ADR-001 Fail-Closed).
#
# من يشغّل هذا السكربت
#   إنسان يملك صلاحية WRITE على المستودع، في طرفية الخاصة، على فرع رأس الـ PR
#   (arena/9ef72444-celasay). وكيل محصور بفرع جلسة (مثل arena/5df0a317-celasay)
#   لا يجوز له تشغيل المراحل المُغيّرة — يمكنه فقط مرحلتي 0 و 4 (للقراءة فقط).
#
# مبادئ التصميم (مستوحاة من حوكمة الـ PR نفسه: fail-closed)
#   • للقراءة فقط افتراضيًا. التغييرات (push / rerun / merge) تحدث فقط عندما
#     يُضبط CONFIRM=1 صراحةً.
#   • معرّفات الـ runs تُكتشف طازجة من `gh run list` مطابقةً لـ SHA الجديد.
#     المعرّفات القديمة (مثل تشغيل الـ push المُلغى 51362770903) لا تُعاد أبدًا
#     — تخرج من السياق بمجرد تغيّر الـ SHA، تمامًا كما وُثّق.
#   • fail-closed: إن لم تكن أي بوابة GREEN/CLEAN، يتوقف السكربت ويطبع الدليل.
#     لا دمج جزئي.
#   • دمج عادي فقط (gh pr merge --merge)، أبدًا --admin.
#
# تحسينات المراجعة (review-driven):
#   • يُفرّق صراحةً بين conclusion: failure (→ rerun --failed) و
#     cancelled|timed_out|action_required (→ إعادة تشغيل كاملة لاستبداله
#     بتشغيل أخضر على الـ SHA الجديد).
#   • polling + timeout مع تصفية headSha داخل jq يتعامل مع تأخر ظهور الـ run_id
#     وتبادل ترتيب ظهور push/pull_request.
#   • DEPLOY_HEALTH_URL افتراضيًا لرابط الإنتاج (قابل للتجاوز).
#   • عند MERGE_SIGN=1: يتحقق من وجود user.signingkey و gpg، ويعمل git merge
#     --abort عند الفشل لئلا يبقى الفرع في حالة MERGE_HEAD معلّقة.
#
# الاستخدام:
#   bash runbooks/pr293-merge-gate.sh                      # تجفيف (للقراءة فقط)
#   CONFIRM=1 bash runbooks/pr293-merge-gate.sh            # تنفيذ الدمج+الدفع+الدمج
#   CONFIRM=1 MERGE_SIGN=1 DEPLOY_HEALTH_URL=https://x/api/health \
#       bash runbooks/pr293-merge-gate.sh
#
set -euo pipefail

# ── الإعداد (يمكن تجاوزه عبر متغيرات البيئة) ────────────────────────────────
PR_NUMBER="${PR_NUMBER:-293}"
BASE="${BASE:-main}"
EXPECTED_HEAD_SHA="${EXPECTED_HEAD_SHA:-5531961aaaba49dc27a8290b19c04e3e4a4b1f3e}"
EXPECTED_MAIN_SHA="${EXPECTED_MAIN_SHA:-f472b4d193eb8f1f25df0e101b6ac67586dd97a3}"
# رابط الإنتاج الفعلي بعد دمج main (تجاوزه إن اختلفت النطاقات):
DEPLOY_HEALTH_URL="${DEPLOY_HEALTH_URL:-https://celasay.vercel.app/api/health}"
MERGE_SIGN="${MERGE_SIGN:-0}"                # اضبط 1 لاستخدام `git merge -S`
CONFIRM="${CONFIRM:-0}"                      # اضبط 1 للسماح بـ push/merge/rerun
POLL_INTERVAL="${POLL_INTERVAL:-20}"         # ثوانٍ
POLL_TIMEOUT="${POLL_TIMEOUT:-1200}"         # ثوانٍ (20 دقيقة)
NEXT_PR="${NEXT_PR:-283}"                    # تحضير للقراءة فقط بعد التوقف

# حالة مُشتقّة أثناء التشغيل
HEAD_REF=""
HEAD_SHA=""
NEW_SHA=""

log()  { printf '\033[1;34m[runbook]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[fail-closed]\033[0m %s\n' "$*" >&2; exit 1; }

# بوابة التأكيد: لا تكمل التغييرات إلا إذا CONFIRM=1
confirm_or_dryrun() {
  if [[ "$CONFIRM" != "1" ]]; then
    warn "DRY-RUN: CONFIRM ليس 1 ← تخطّي التغيير. أعِد التشغيل مع CONFIRM=1 لتنفيذ: $*"
    return 1
  fi
  return 0
}

# ── Phase 0: الشروط المسبقة (للقراءة فقط) ──────────────────────────────────
phase0_preconditions() {
  log "المرحلة 0 ─ الشروط المسبقة (للقراءة فقط)"
  command -v gh >/dev/null 2>&1 || die "gh غير مثبّت."
  gh auth status >/dev/null 2>&1 || die "لم يتم تسجيل الدخول إلى gh ككاتب للمستودع."
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "ليس داخل مستودع git."

  log "جلب آخر المراجع..."
  git fetch --prune origin "+refs/heads/*:refs/remotes/origin/*" >/dev/null 2>&1

  # اشتقّ فرع رأس الـ PR وSHA حيًا (لا تثق أبدًا بحالة قديمة)
  local pr_json
  pr_json=$(gh pr view "$PR_NUMBER" --json number,state,mergeable,headRefName,headRefOid,baseRefName,mergeStateStatus) \
    || die "تعذّرت قراءة PR #$PR_NUMBER"
  echo "$pr_json" | jq .

  local state head_ref head_sha base_ref mergeable
  state=$(echo "$pr_json"      | jq -r .state)
  head_ref=$(echo "$pr_json"   | jq -r .headRefName)
  head_sha=$(echo "$pr_json"   | jq -r .headRefOid)
  base_ref=$(echo "$pr_json"   | jq -r .baseRefName)
  mergeable=$(echo "$pr_json"  | jq -r .mergeable)

  [[ "$state" == "OPEN" ]]      || die "PR #$PR_NUMBER بحالة $state وليس OPEN."
  [[ "$base_ref" == "$BASE" ]]  || die "قاعدة PR هي $base_ref بينما المتوقع $BASE."
  [[ "$mergeable" == "MERGEABLE" ]] || die "mergeable=$mergeable (ليس MERGEABLE)."

  HEAD_REF="$head_ref"
  HEAD_SHA="$head_sha"
  log "فرع رأس PR = $HEAD_REF  (sha $HEAD_SHA)"
  if [[ "$HEAD_SHA" == "$EXPECTED_HEAD_SHA" ]]; then
    log "sha الرأس يطابق المتوقع $EXPECTED_HEAD_SHA ✔"
  else
    warn "sha الرأس ($HEAD_SHA) ≠ المتوقع ($EXPECTED_HEAD_SHA) — أعد التقييم قبل المتابعة."
  fi
}

# أحدث تشغيل على فرع + حدث + sha محدد.
# ملاحظة: نسخة gh المستخدمة لا تدعم --event في `gh run list`، لذا نجلب حقل
# event ونصفيه داخل jq. (العلم --event غير متوفر هنا.)
latest_run_on_sha() {
  local branch="$1" event="$2" sha="$3"
  gh run list --branch "$branch" --limit 100 \
    --json databaseId,headSha,status,conclusion,createdAt,name,event \
    | jq -r --arg sha "$sha" --arg ev "$event" \
        '([ .[] | select(.headSha==$sha and .event==$ev) ] | .[0])'
}

# انتظر حتى يكتمل تشغيل ويكون success.
#   يرجع 0 = success، 2 = فشل/إلغاء/انتهاء/مطلوب-إجراء، 3 = انتهاء المهلة
wait_run_success() {
  local branch="$1" event="$2" sha="$3" label="$4"
  local deadline=$(( $(date +%s) + POLL_TIMEOUT ))
  while (( $(date +%s) < deadline )); do
    local run status conclusion
    run=$(latest_run_on_sha "$branch" "$event" "$sha")
    if [[ -z "$run" || "$run" == "null" ]]; then
      # قد يتأخر ظهور الـ run_id الجديد ثوانٍ بعد الدفع — نواصل الانتظار.
      log "$label: لا يوجد تشغيل بعد على $sha — انتظار ظهوره..."
      sleep "$POLL_INTERVAL"; continue
    fi
    status=$(echo "$run"     | jq -r '.status // "none"')
    conclusion=$(echo "$run" | jq -r '.conclusion // "none"')
    log "$label run: status=$status conclusion=$conclusion"
    if [[ "$status" == "completed" ]]; then
      if [[ "$conclusion" == "success" ]]; then return 0; fi
      return 2
    fi
    sleep "$POLL_INTERVAL"
  done
  return 3
}

# إعادة تشغيل تشغيل محدد وانتظار اكتماله أخضر.
#   $1 = run id ، $2 = flags إضافية ("" أو "--failed")
rerun_run() {
  local id="$1" flags="$2"
  if ! confirm_or_dryrun "rerun ${flags:+$flags }$id"; then return 0; fi
  gh run rerun "$id" ${flags:+$flags} || die "فشلت إعادة التشغيل لـ $id."
  local deadline=$(( $(date +%s) + POLL_TIMEOUT ))
  while (( $(date +%s) < deadline )); do
    local sc st co
    sc=$(gh run view "$id" --json status,conclusion | jq -r '"\(.status) \(.conclusion)"')
    read -r st co <<< "$sc"
    if [[ "$st" == "completed" ]]; then
      if [[ "$co" == "success" ]]; then return 0; else return 2; fi
    fi
    sleep "$POLL_INTERVAL"
  done
  return 3
}

# ── Phase 1: التحديث والدفع (مُغيّر، محمي) ──────────────────────────────────
phase1_update_and_push() {
  log "المرحلة 1 ─ دمج $BASE ثم الدفع (تغيير)"
  [[ -n "${HEAD_REF:-}" ]] || die "HEAD_REF غير مضبوط؛ شغّل المرحلة 0 أولًا."

  if [[ "$CONFIRM" != "1" ]]; then
    warn "DRY-RUN: سيُنفَّذ 'git merge --no-ff origin/$BASE' داخل $HEAD_REF ثم 'git push origin $HEAD_REF'."
    warn "أعِد التشغيل مع CONFIRM=1 للتنفيذ الفعلي. سيُكتشف NEW_SHA لاحقًا للمرحلة 2."
    return 0
  fi

  # حماية العمل المحلي: شجرة نظيفة + توقيع قابل للتطبيق
  if [[ -n "$(git status --porcelain)" ]]; then
    die "شجرة العمل غير نظيفة — نظّفها (git stash/commit) قبل الدمج."
  fi

  local merge_arg=(--no-ff)
  if [[ "$MERGE_SIGN" == "1" ]]; then
    command -v gpg >/dev/null 2>&1 || die "MERGE_SIGN=1 لكن gpg غير مثبّت."
    local key
    key=$(git config --get user.signingkey || true)
    [[ -n "$key" ]] || die "MERGE_SIGN=1 لكن user.signingkey غير مضبوط (نفّذ: git config --global user.signingkey <keyid>)."
    merge_arg+=(-S)
    log "التوقيع مُفعّل (مفتاح: ${key:0:16}…)."
  fi

  git checkout -B "$HEAD_REF" "origin/$HEAD_REF" || die "تعذّر checkout لـ $HEAD_REF"
  git fetch origin "$BASE" >/dev/null 2>&1
  log "دمج origin/$BASE في $HEAD_REF (no-ff${MERGE_SIGN:+ مُوقّع})..."
  # عند فشل الدمج (تعارض/فشل توقيع) نُجهض لئلا يبقى MERGE_HEAD معلّقًا.
  if ! git merge "${merge_arg[@]}" "origin/$BASE" -m "merge $BASE into $HEAD_REF"; then
    git merge --abort 2>/dev/null || true
    die "تعارض/فشل في الدمج — تم إجهاضه (git merge --abort). لا حالة MERGE_HEAD معلّقة."
  fi

  NEW_SHA=$(git rev-parse HEAD)
  log "sha المحلي الجديد = $NEW_SHA"
  git push origin "$HEAD_REF" || die "فشل الدفع (بقي الالتزام محليًا فقط، لا حالة معلّقة)."
  log "تم الدفع. sha رأس PR الجديد = $NEW_SHA"
}

# ── Phase 2: فحص الـ runs بعد الدفع (للقراءة فقط + إعادة مشروطة) ────────
phase2_check_runs() {
  local sha="${NEW_SHA:-$HEAD_SHA}"
  log "المرحلة 2 ─ التحقق من الـ runs على ${sha}"

  # التشغيل التحكيمي هو pull_request: يجب أن يكون أخضر على الـ SHA الجديد.
  wait_run_success "$HEAD_REF" pull_request "$sha" "pull_request" \
    || die "تشغيل pull_request غير أخضر على $sha (انظر الأعلى)."

  # تشغيل الـ push: نُفرّق صراحةً بين الحالات.
  local prun push_id push_conc
  prun=$(latest_run_on_sha "$HEAD_REF" push "$sha")
  push_id=$(echo "$prun" | jq -r '.databaseId // empty')
  push_conc=$(echo "$prun" | jq -r '.conclusion // "none"')

  if [[ -z "$push_id" ]]; then
    warn "لا يوجد تشغيل push على $sha (ربما لا يوجد push workflow). تخطّي."
  elif [[ "$push_conc" == "success" ]]; then
    log "تشغيل push $push_id أخضر ✔ (لا إعادة)."
  elif [[ "$push_conc" == "failure" ]]; then
    log "تشغيل push $push_id FAILED → rerun --failed"
    rerun_run "$push_id" "--failed" \
      || die "تشغيل push ما زال غير أخضر بعد rerun --failed."
  elif [[ "$push_conc" == "cancelled" || "$push_conc" == "timed_out" || "$push_conc" == "action_required" ]]; then
    # تشغيل مُلغى/منتهٍ/يتطلب إجراءً غير كافٍ: نعيد تشغيله كاملًا لاستبداله
    # بتشغيل أخضر على الـ SHA الجديد (بوابة الحماية قد لا تقبل الملغى).
    warn "تشغيل push $push_id انتهى بـ $push_conc (غير كافٍ) → إعادة تشغيل كاملة."
    rerun_run "$push_id" "" \
      || die "تشغيل push ما زال غير أخضر بعد إعادة التشغيل الكاملة."
  else
    warn "تشغيل push $push_id بحالة غير متوقعة: $push_conc — راجعه يدويًا."
  fi
}

# ── Phase 3: بوابة الدمج (مُغيّرة، محمية) ──────────────────────────────────
phase3_merge_gate() {
  log "المرحلة 3 ─ بوابة الدمج"
  local pr_json mstate mstatus
  pr_json=$(gh pr view "$PR_NUMBER" --json mergeStateStatus,mergeable,state)
  mstate=$(echo "$pr_json"  | jq -r .mergeStateStatus)   # CLEAN / BLOCKED / UNSTABLE / BEHIND ...
  mstatus=$(echo "$pr_json" | jq -r .mergeable)          # MERGEABLE ...
  log "mergeStateStatus=$mstate  mergeable=$mstatus"

  [[ "$mstatus" == "MERGEABLE" ]] || die "mergeable=$mstatus (ليس MERGEABLE)."
  [[ "$mstate" == "CLEAN" ]]      || die "mergeStateStatus=$mstate (ليس CLEAN) — انتظر استقرار الـ rollup/الفحوصات."

  # اشتراط نجاح كل الفحوصات المطلوبة
  local bad
  bad=$(gh pr checks "$PR_NUMBER" --json name,state \
        | jq -r '.[] | select(.state!="PASS" and .state!="SKIPPED") | .name')
  if [[ -n "$bad" ]]; then
    die "فحوصات غير ناجحة موجودة: $(echo "$bad" | tr '\n' ' ')"
  fi
  log "كل الفحوصات المطلوبة PASS/SKIPPED ✔"

  # تأكيد أن رأس PR قد تغيّر فعلًا عن المتوقع القديم (الـ SHA تغيّر)
  local live_head
  live_head=$(gh pr view "$PR_NUMBER" --json headRefOid | jq -r .headRefOid)
  if [[ "$live_head" == "$EXPECTED_HEAD_SHA" && -n "${NEW_SHA:-}" ]]; then
    warn "رأس PR ($live_head) لم يتغيّر بعد عن المتوقع القديم — تأكد من اكتمال الدفع."
  fi

  if confirm_or_dryrun "merge PR #$PR_NUMBER"; then
    gh pr merge "$PR_NUMBER" --merge --delete-branch=false \
      || die "فشل الدمج."
    log "تم دمج PR #$PR_NUMBER (دمج عادي، بلا --admin)."
  else
    warn "لم يُدمج (DRY-RUN)."
  fi
}

# ── Phase 4: التحقق اللاحق والتوقف (للقراءة فقط) ───────────────────────────
phase4_post_verify() {
  log "المرحلة 4 ─ التحقق اللاحق والتوقف"
  git fetch origin "$BASE" >/dev/null 2>&1
  local new_main
  new_main=$(git rev-parse "origin/$BASE")
  log "رأس $BASE الجديد = $new_main"

  if [[ -n "$DEPLOY_HEALTH_URL" ]]; then
    log "فحص $DEPLOY_HEALTH_URL (رابط الإنتاج) ..."
    if curl -fsS --max-time 15 "$DEPLOY_HEALTH_URL"; then
      log "الصحة OK ✔"
    else
      warn "فحص الصحة فشل أو غير قابل للوصول (تأكد من النطاق/النشر)."
    fi
  else
    warn "DEPLOY_HEALTH_URL فارغ — تخطّي /api/health."
  fi

  log "توقف. التالي: تحضير PR #$NEXT_PR في وضع القراءة فقط."
  log "تحضير للقراءة فقط: gh pr view $NEXT_PR ; gh pr checks $NEXT_PR"
}

main() {
  command -v jq >/dev/null 2>&1 || die "jq مطلوب."
  command -v gh >/dev/null 2>&1 || die "gh مطلوب."
  phase0_preconditions
  phase1_update_and_push
  phase2_check_runs
  phase3_merge_gate
  phase4_post_verify
  log "اكتمل."
}

main "$@"
