#!/usr/bin/env bash
# READ-ONLY inspection of the B2 backup bucket (2026-12-01): where the space is. Prints sizes by top-level
# prefix (files/ deleted/ manifest/), files/ by Supabase bucket, deleted/<date> by day, the bucket's lifecycle
# rules, and — the number B2 actually bills — ALL versions (current + superseded) vs current only. Then the
# latest manifest's bytes by bucket × state (ok / orphan / missing). Lists and reads only: no sync, no delete,
# no settings change. Run from GitHub → Actions → "Storage backup — inspect" → Run workflow; paste the output
# to Claude Code (it contains no secrets). Same credentials/remote shape as storage-backup.sh.
set -euo pipefail
: "${B2_KEY_ID:?set the GitHub secret B2_KEY_ID}"
: "${B2_APPLICATION_KEY:?set the GitHub secret B2_APPLICATION_KEY}"
: "${B2_BUCKET:?set the GitHub variable B2_BUCKET}"
export RCLONE_CONFIG_B2_TYPE=b2 RCLONE_CONFIG_B2_ACCOUNT="$B2_KEY_ID" RCLONE_CONFIG_B2_KEY="$B2_APPLICATION_KEY"
mb() { jq -r '"\(.count) files, \(.bytes / 1048576 | . * 10 | round / 10) MB"'; }
sz() { rclone size --json "$1" --fast-list "${@:2}" 2>/dev/null || echo '{"count":0,"bytes":0}'; }

echo "== A. lifecycle rules on bucket $B2_BUCKET (empty = none; B2 then keeps every version forever)"
rclone backend lifecycle "B2:$B2_BUCKET" 2>&1 || echo "(could not read the lifecycle rules with this key)"

echo "== B. CURRENT versions only, by top-level prefix"
for p in files deleted manifest; do echo "  $p/: $(sz "B2:$B2_BUCKET/$p" | mb)"; done

echo "== C. ALL versions (current + superseded) — what B2 bills"
echo "  whole bucket: $(sz "B2:$B2_BUCKET" --b2-versions | mb)"
for p in files deleted manifest; do echo "  $p/ all versions: $(sz "B2:$B2_BUCKET/$p" --b2-versions | mb)"; done

echo "== D. files/ by Supabase bucket (current | all versions)"
for b in $(rclone lsf "B2:$B2_BUCKET/files" --dirs-only 2>/dev/null | tr -d /); do
  echo "  $b: $(sz "B2:$B2_BUCKET/files/$b" | mb) | $(sz "B2:$B2_BUCKET/files/$b" --b2-versions | mb)"
done

echo "== E. deleted/<date> by day (current versions)"
for d in $(rclone lsf "B2:$B2_BUCKET/deleted" --dirs-only 2>/dev/null | tr -d / | sort); do
  echo "  deleted/$d: $(sz "B2:$B2_BUCKET/deleted/$d" | mb)"
done

echo "== F. the 12 largest objects under deleted/ (all versions)"
rclone lsf -R --files-only --format sp "B2:$B2_BUCKET/deleted" --b2-versions 2>/dev/null | sort -rn | head -12 | awk -F';' '{printf "  %.1f MB  %s\n", $1/1048576, $2}' || true

echo "== G. latest manifest: bytes by bucket × state (ok = owned by a database row, orphan = nothing points at it, missing = row points at a file that is gone)"
rclone cat "B2:$B2_BUCKET/manifest/manifest.csv" 2>/dev/null | awk -F',' 'NR>1 {k=$1" "$5; n[k]++; b[k]+=$3} END {for (k in n) printf "  %-32s %5d files  %8.1f MB\n", k, n[k], b[k]/1048576}' | sort || echo "  (no manifest.csv)"
echo "INSPECT DONE"
