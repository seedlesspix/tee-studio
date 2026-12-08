#!/usr/bin/env bash
# The nightly storage backup (2026-10-29): EVERY bucket in Supabase Storage (clipart, fonts,
# garment-swatches, design-exports, customer-uploads, designs, pet-photos — and any bucket added later)
# copied to one Backblaze B2 bucket with rclone, run by .github/workflows/storage-backup.yml at 3:30 AM
# Chicago and by its "Run workflow" button. Modelled on quote-builder's backup with three differences:
# several buckets (the list comes from Supabase itself, so a new bucket is covered automatically and the
# run FAILS if the list comes back empty); files are compared by size AND time, because this app
# overwrites files in place (replacing a mockup, a font, a clipart file, re-saving an order) and a
# same-size replacement would slip past a size-only compare; and the path-to-design manifest comes from
# the app (POST /api/backup/manifest, which reconciles the database's references against this script's
# own listing of the buckets). A file Supabase no longer has is moved, not deleted: to deleted/<date>/ in
# B2, kept KEEP_DAYS days. The job fails when B2 holds fewer files or bytes than Supabase for any bucket.
# healthchecks.io is pinged at the start, on success (with the summary) and on failure. Every credential
# comes from the environment (GitHub secrets): nothing is in the repo. The layout in B2:
#   files/<bucket>/<path>                  every bucket as it is, same paths as Supabase
#   deleted/<YYYY-MM-DD>/<bucket>/<path>   what Supabase no longer had on that day, kept KEEP_DAYS days
#   manifest/manifest.csv                  the newest path-to-design list (ok / orphan / missing per file)
#   manifest/history/manifest-<date>.csv   one per run, kept KEEP_DAYS days
# See BACKUP.md for the setup, the restores and the monitoring. NOT covered: the database (Supabase Pro backs it
# up daily). Cloudinary IS covered since 2026-12-01 (Part 2: scripts/cloudinary-backup.sh, called from step 1.5).
#
# LESSON 2026-12-01: the sync used use_server_modtime WITHOUT --update, which rclone documents as "all files
# modified at any time other than the last upload time are uploaded again" — so every night re-copied the whole
# library and moved the previous copy into deleted/<date>/ (15 × ~600 MB), the free 10 GB cap was hit on Nov 14,
# B2 refused writes and the backup failed for 16 nights. Now: --update (the documented pairing), deleted/ kept
# KEEP_DAYS=30, a TRIPWIRE that refuses a run that would change more than a quarter of a bucket (override with the
# "allow mass change" Run-workflow input for a real bulk re-export), a one-off purge input for deleted/ folders,
# and a space summary every night so growth is visible in the log.
set -euo pipefail

# Nothing configured yet (the repo was pushed before the one-time setup in BACKUP.md): say so and stop
# cleanly, so the nightly schedule does not email a failure every day until the secrets exist. Once ANY
# secret is set, a missing one is a real misconfiguration and fails below.
if [ -z "${SUPABASE_S3_ACCESS_KEY_ID:-}${B2_KEY_ID:-}${B2_APPLICATION_KEY:-}${BACKUP_MANIFEST_SECRET:-}" ]; then
  echo "Backup not configured yet: no secrets are set. Follow BACKUP.md → One-time setup, then Run workflow again."
  exit 0
fi

: "${SUPABASE_S3_ACCESS_KEY_ID:?set the GitHub secret SUPABASE_S3_ACCESS_KEY_ID}"
: "${SUPABASE_S3_SECRET_ACCESS_KEY:?set the GitHub secret SUPABASE_S3_SECRET_ACCESS_KEY}"
: "${B2_KEY_ID:?set the GitHub secret B2_KEY_ID}"
: "${B2_APPLICATION_KEY:?set the GitHub secret B2_APPLICATION_KEY}"
: "${B2_BUCKET:?set the GitHub variable B2_BUCKET}"
: "${BACKUP_MANIFEST_SECRET:?set the GitHub secret BACKUP_MANIFEST_SECRET}"
SUPABASE_S3_ENDPOINT="${SUPABASE_S3_ENDPOINT:-https://yatiairlyensmcwbpldx.storage.supabase.co/storage/v1/s3}"
SUPABASE_S3_REGION="${SUPABASE_S3_REGION:-us-west-2}"
MANIFEST_URL="${MANIFEST_URL:-https://create.tshirtdeli.com/api/backup/manifest}"
HEALTHCHECKS_PING_URL="${HEALTHCHECKS_PING_URL:-}"
KEEP_DAYS="${KEEP_DAYS:-30}"
PURGE_DELETED_BEFORE="${PURGE_DELETED_BEFORE:-}"   # Run-workflow input, one-off: purge deleted/<date> dated before this day
ALLOW_MASS_CHANGE="${ALLOW_MASS_CHANGE:-0}"        # Run-workflow input: let a run change more than a quarter of a bucket
TODAY="$(date -u +%F)"
WORK="$(mktemp -d)"

# rclone's two remotes, from the environment only (no config file): SUPA is Supabase Storage over its S3 endpoint, B2 the backup.
export RCLONE_CONFIG_SUPA_TYPE=s3 RCLONE_CONFIG_SUPA_PROVIDER=Other RCLONE_CONFIG_SUPA_FORCE_PATH_STYLE=true
export RCLONE_CONFIG_SUPA_ACCESS_KEY_ID="$SUPABASE_S3_ACCESS_KEY_ID" RCLONE_CONFIG_SUPA_SECRET_ACCESS_KEY="$SUPABASE_S3_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_SUPA_ENDPOINT="$SUPABASE_S3_ENDPOINT" RCLONE_CONFIG_SUPA_REGION="$SUPABASE_S3_REGION"
# Compare by the server's own Last-Modified from the listing (no per-object HEAD, one stable stamp per
# object) rather than object metadata — quote-builder saw metadata stamps differ between runs.
export RCLONE_CONFIG_SUPA_USE_SERVER_MODTIME=true
export RCLONE_CONFIG_B2_TYPE=b2 RCLONE_CONFIG_B2_ACCOUNT="$B2_KEY_ID" RCLONE_CONFIG_B2_KEY="$B2_APPLICATION_KEY"
export RCLONE_B2_HARD_DELETE=true   # a delete in B2 is a real delete: the history lives in deleted/<date>, not in B2 file versions

ping() { if [ -n "$HEALTHCHECKS_PING_URL" ]; then curl -fsS -m 10 --retry 3 -o /dev/null "${@:2}" "$HEALTHCHECKS_PING_URL$1" || echo "healthchecks ping$1 did not go through"; fi; }
trap 'echo "BACKUP FAILED"; ping /fail' ERR
ping /start

echo "== 0. which buckets Supabase has"
# The S3 root lists the project's buckets. An empty list is treated as a failure, never as "nothing to do":
# coverage must not silently shrink to zero because a listing call changed.
# Three attempts, 30 s apart: a one-off blip at Supabase's S3 endpoint used to end the whole night in
# under 10 seconds (2026-12-08 run) — a retry is cheaper than a failure email and a day-old backup.
list_buckets() { rclone lsjson "SUPA:" --retries 3 --low-level-retries 20 | jq -r '.[] | select(.IsDir) | .Name' | sort; }
BUCKET_LIST=""
for attempt in 1 2 3; do
  if BUCKET_LIST="$(list_buckets)"; then break; fi
  echo "   bucket listing failed (attempt $attempt of 3)"; [ "$attempt" -lt 3 ] && sleep 30
done
mapfile -t BUCKETS < <(printf '%s\n' "$BUCKET_LIST" | grep -v '^$' || true)   # an empty answer must stay EMPTY (not one blank name) so the guard below fires
if [ "${#BUCKETS[@]}" -eq 0 ]; then echo "Supabase returned no buckets — refusing to continue"; false; fi
echo "buckets: ${BUCKETS[*]}"

mbline() { jq -r '"\(.count) files, \(.bytes / 1048576 | round) MB"'; }
if [ -n "$PURGE_DELETED_BEFORE" ]; then
  echo "== 0.5 one-off purge (Run-workflow input): deleted/<date> folders dated before $PURGE_DELETED_BEFORE"
  [[ "$PURGE_DELETED_BEFORE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "purge_deleted_before must be YYYY-MM-DD"; false; }
  for d in $(rclone lsf "B2:$B2_BUCKET/deleted" --dirs-only 2>/dev/null | tr -d / | sort); do
    if [[ "$d" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && [[ "$d" < "$PURGE_DELETED_BEFORE" ]]; then
      echo "   purging deleted/$d ($(rclone size --json "B2:$B2_BUCKET/deleted/$d" --fast-list | mbline))"
      rclone purge "B2:$B2_BUCKET/deleted/$d"
    fi
  done
fi

echo "== 0.6 can B2 take a write? (Backblaze keeps enforcing its storage cap for a while after a purge)"
if ! echo "$TODAY" | rclone rcat "B2:$B2_BUCKET/manifest/.write-check" --retries 3 --low-level-retries 20 2>"$WORK/write-check.txt"; then
  echo "B2 refuses writes: $(grep -o 'storage cap exceeded[^(]*' "$WORK/write-check.txt" | head -1 || tail -1 "$WORK/write-check.txt")"
  echo "If that is the storage cap: Backblaze is still counting files that were just deleted. Wait 15–30 minutes and Run workflow again, or raise the cap on the Caps & Alerts page (usage will settle near 1.5 GB)."
  false
fi

echo "== 1. files: every bucket -> B2 $B2_BUCKET/files/<bucket> (deletions to deleted/$TODAY/<bucket>)"
for b in "${BUCKETS[@]}"; do
  echo "-- $b"
  # Tripwire: more than a quarter of the bucket changing (and more than 100 files) is either a real bulk re-export
  # (tick "allow mass change") or the 2026-12-01 bug shape — never let it refill the bucket. Two independent
  # counts, the larger wins: every "Skipped … as --dry-run" line of a dry run of the exact sync (what rclone itself
  # would do), and rclone check's size-only difference list (new / gone / size-changed, independent of modtimes).
  # The first failed run after the fix reported 2 while the real sync queued 16+ moves — hence the second count
  # and the sample lines printed below, so the log shows WHAT would change, not just how many.
  SRC_N="$(rclone size --json "SUPA:$b" --fast-list | jq -r .count)"
  rclone sync "SUPA:$b" "B2:$B2_BUCKET/files/$b" --backup-dir "B2:$B2_BUCKET/deleted/$TODAY/$b" --update --fast-list --dry-run > "$WORK/dry-$b.txt" 2>&1 || true
  WOULD="$(grep -c 'Skipped .* as --dry-run' "$WORK/dry-$b.txt" || true)"
  DRY_ERR="$(grep -c 'ERROR' "$WORK/dry-$b.txt" || true)"
  rclone check "SUPA:$b" "B2:$B2_BUCKET/files/$b" --size-only --fast-list --combined "$WORK/check-$b.txt" >/dev/null 2>&1 || true
  DIFF="$(grep -cv '^=' "$WORK/check-$b.txt" 2>/dev/null || true)"
  echo "   $SRC_N files in Supabase; dry run: $WOULD would change (${DRY_ERR} errors); size check: $DIFF differ (new / gone / size-changed)"
  # (grep exits 1 when it finds nothing; under set -e/pipefail that must not end the run — it did once, 2026-12-01)
  { grep 'Skipped .* as --dry-run' "$WORK/dry-$b.txt" || true; } | head -3 | sed 's/^/     dry: /'
  { grep -v '^=' "$WORK/check-$b.txt" 2>/dev/null || true; } | head -3 | sed 's/^/     diff: /'
  CHANGES=$(( WOULD > DIFF ? WOULD : DIFF ))
  if [ "$CHANGES" -gt 100 ] && [ $((CHANGES * 4)) -gt "$SRC_N" ] && [ "$ALLOW_MASS_CHANGE" != "1" ]; then
    echo "   REFUSING: more than a quarter of $b would change. A real bulk re-export? Run workflow with 'allow mass change' ticked."
    false
  fi
  rclone sync "SUPA:$b" "B2:$B2_BUCKET/files/$b" --backup-dir "B2:$B2_BUCKET/deleted/$TODAY/$b" --update \
    --fast-list --transfers 8 --checkers 16 --stats 30s --stats-one-line -v
done

echo "== 1.5 Cloudinary (Part 2): every asset -> B2 $B2_BUCKET/cloudinary/ (never deleted there)"
bash scripts/cloudinary-backup.sh "$WORK/cloudinary.json"

echo "== 2. the path-to-design manifest (the app reconciles its references against this listing)"
: > "$WORK/parts.json"
for b in "${BUCKETS[@]}"; do
  rclone lsjson -R --files-only --no-mimetype "SUPA:$b" | jq -c --arg b "$b" '[.[] | {bucket: $b, path: .Path, bytes: .Size, modified: .ModTime}]' >> "$WORK/parts.json"
done
jq -s --slurpfile c "$WORK/cloudinary.json" '{files: add, cloudinary: $c[0]}' "$WORK/parts.json" > "$WORK/listing.json"
LISTED="$(jq '.files | length' "$WORK/listing.json")"
echo "listed $LISTED files across ${#BUCKETS[@]} buckets"
curl -fsS -m 120 --retry 2 -X POST -H "Authorization: Bearer $BACKUP_MANIFEST_SECRET" -H "Content-Type: application/json" \
  --data-binary "@$WORK/listing.json" -D "$WORK/headers.txt" -o "$WORK/manifest.csv" "$MANIFEST_URL"
head -1 "$WORK/manifest.csv" | grep -q '^bucket,path,bytes,modified,state,' || { echo "the manifest did not come back as expected:"; head -c 300 "$WORK/manifest.csv"; echo; false; }
SUMMARY="$(grep -i '^x-backup-summary:' "$WORK/headers.txt" | tail -1 | cut -d' ' -f2- | tr -d '\r')"
echo "manifest rows: $(($(wc -l < "$WORK/manifest.csv") - 1)) · $SUMMARY"
case "$SUMMARY" in *" missing=0 "*) ;; *) echo "NOTE: some database rows point at files that are not in Supabase any more (state=missing in the manifest) — worth a look, not a backup failure";; esac
rclone copyto "$WORK/manifest.csv" "B2:$B2_BUCKET/manifest/manifest.csv"
rclone copyto "$WORK/manifest.csv" "B2:$B2_BUCKET/manifest/history/manifest-$TODAY.csv"

echo "== 3. the count check, per bucket"
TOTAL_SRC=0; TOTAL_DST=0; SHORT=0
for b in "${BUCKETS[@]}"; do
  SRC="$(rclone size --json "SUPA:$b" --fast-list)"; DST="$(rclone size --json "B2:$B2_BUCKET/files/$b" --fast-list 2>/dev/null || echo '{"count":0,"bytes":0}')"
  SRC_N="$(echo "$SRC" | jq -r .count)"; SRC_B="$(echo "$SRC" | jq -r .bytes)"
  DST_N="$(echo "$DST" | jq -r .count)"; DST_B="$(echo "$DST" | jq -r .bytes)"
  echo "$b: Supabase $SRC_N files, $SRC_B bytes · B2 $DST_N files, $DST_B bytes"
  if [ "$DST_N" -lt "$SRC_N" ] || [ "$DST_B" -lt "$SRC_B" ]; then echo "  B2 is short of Supabase for $b"; SHORT=1; fi
  TOTAL_SRC=$((TOTAL_SRC + SRC_N)); TOTAL_DST=$((TOTAL_DST + DST_N))
done
if [ "$SHORT" -ne 0 ]; then echo "the backup is not complete"; false; fi

echo "== 3.5 space in B2 (so growth shows in every log; B2 bills ALL versions)"
for p in files cloudinary deleted manifest; do echo "   $p/: $(rclone size --json "B2:$B2_BUCKET/$p" --fast-list 2>/dev/null | mbline || echo 'n/a')"; done
SPACE="$(rclone size --json "B2:$B2_BUCKET" --fast-list --b2-versions | mbline)"
echo "   whole bucket, all versions: $SPACE"

echo "== 4. prune deleted/<date> and manifest history older than $KEEP_DAYS days"
CUT="$(python3 -c "import datetime; print((datetime.date.today() - datetime.timedelta(days=$KEEP_DAYS)).isoformat())")"
for d in $(rclone lsf "B2:$B2_BUCKET/deleted" --dirs-only 2>/dev/null | tr -d / || true); do
  if [[ "$d" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && [[ "$d" < "$CUT" ]]; then echo "removing deleted/$d"; rclone purge "B2:$B2_BUCKET/deleted/$d"; fi
done
for f in $(rclone lsf "B2:$B2_BUCKET/manifest/history" --files-only 2>/dev/null || true); do
  if [[ "$f" =~ ^manifest-([0-9]{4}-[0-9]{2}-[0-9]{2})\.csv$ ]] && [[ "${BASH_REMATCH[1]}" < "$CUT" ]]; then echo "removing manifest/history/$f"; rclone deletefile "B2:$B2_BUCKET/manifest/history/$f"; fi
done

echo "BACKUP OK: $TOTAL_DST files in B2 (Supabase $TOTAL_SRC) across ${#BUCKETS[@]} buckets, manifest written, history kept $KEEP_DAYS days · bucket $SPACE"
ping "" --data-raw "BACKUP OK: $TOTAL_DST files in B2 (Supabase $TOTAL_SRC), ${#BUCKETS[@]} buckets · bucket $SPACE · $SUMMARY"
