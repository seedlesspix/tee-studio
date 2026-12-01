#!/usr/bin/env bash
# Part 2 of the storage backup (2026-12-01): every asset in the Cloudinary account — customer upload originals
# (the AI/PSD/HEIC files and their renditions), remove-background cutouts — copied into the SAME B2 bucket under
#   cloudinary/<resource_type>/<public_id>[.<format>]     (raw assets keep their public_id as-is: it already has the extension)
# Incremental: only assets missing from B2 or whose size differs are copied, streamed straight from Cloudinary's
# delivery URL into B2 (rclone copyurl — nothing lands on the runner's disk). NEVER deletes in B2: order artwork is
# kept forever, so a deletion in Cloudinary must not propagate. Called by storage-backup.sh after the Supabase
# buckets, with the B2 remote already in the environment; writes the listing of what B2 holds under cloudinary/ to
# $1 for the manifest (null when the step is not configured, so the app keeps printing the old gap line).
# Needs the GitHub secrets CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET (Cloudinary console → Settings → Access Keys).
# The cloud name is public (it is in every upload URL), so it has a default. Cost: the first run downloads the whole
# library once (Cloudinary bandwidth credits); every later run only new uploads.
set -euo pipefail
OUT="${1:?path for the listing json}"
if [ -z "${CLOUDINARY_API_KEY:-}${CLOUDINARY_API_SECRET:-}" ]; then
  echo "Cloudinary backup not configured (no CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET secrets) — skipping"
  echo 'null' > "$OUT"
  exit 0
fi
: "${CLOUDINARY_API_KEY:?set the GitHub secret CLOUDINARY_API_KEY}"
: "${CLOUDINARY_API_SECRET:?set the GitHub secret CLOUDINARY_API_SECRET}"
: "${B2_BUCKET:?set the GitHub variable B2_BUCKET}"
CLOUD="${CLOUDINARY_CLOUD_NAME:-dlo09tve1}"
W="$(mktemp -d)"

echo "-- listing the Cloudinary account ($CLOUD)"
: > "$W/assets.jsonl"
for rt in image raw video; do
  cursor=""
  while :; do
    resp="$(curl -fsS -m 60 --retry 3 -u "$CLOUDINARY_API_KEY:$CLOUDINARY_API_SECRET" \
      "https://api.cloudinary.com/v1_1/$CLOUD/resources/$rt?type=upload&max_results=500${cursor:+&next_cursor=$cursor}")"
    echo "$resp" | jq -c --arg rt "$rt" '.resources[] | {
      public_id, resource_type: $rt, format: (.format // ""), bytes: (.bytes // 0), url: .secure_url,
      path: ("cloudinary/" + $rt + "/" + .public_id + (if $rt != "raw" and (.format // "") != "" then "." + .format else "" end))
    }' >> "$W/assets.jsonl"
    cursor="$(echo "$resp" | jq -r '.next_cursor // empty')"
    [ -z "$cursor" ] && break
  done
done
N="$(wc -l < "$W/assets.jsonl" | tr -d ' ')"
TOTAL_MB="$(jq -s '[.[].bytes] | add // 0 | . / 1048576 | round' "$W/assets.jsonl")"
echo "   $N assets, $TOTAL_MB MB in the account"

echo "-- what B2 already holds under cloudinary/"
rclone lsjson -R --files-only --no-mimetype "B2:$B2_BUCKET/cloudinary" 2>/dev/null \
  | jq -c '[.[] | {path: ("cloudinary/" + .Path), bytes: .Size}]' > "$W/have.json" || echo '[]' > "$W/have.json"
jq -c --slurpfile have "$W/have.json" \
  '(($have[0] // []) | map({key: .path, value: .bytes}) | from_entries) as $h | select(($h[.path] // -1) != .bytes)' \
  "$W/assets.jsonl" > "$W/todo.jsonl"
TODO="$(wc -l < "$W/todo.jsonl" | tr -d ' ')"
echo "   $TODO to copy (missing or changed), $((N - TODO)) already there"

OK=0; FAIL=0
while IFS= read -r line; do
  url="$(echo "$line" | jq -r .url)"; path="$(echo "$line" | jq -r .path)"
  if rclone copyurl "$url" "B2:$B2_BUCKET/$path" --retries 3 2>"$W/err.txt"; then OK=$((OK + 1))
  else FAIL=$((FAIL + 1)); echo "   FAILED: $path — $(tail -1 "$W/err.txt" | cut -c1-160)"; fi
done < "$W/todo.jsonl"
echo "   copied $OK, failed $FAIL"

# The listing the manifest reconciles against the database's Cloudinary references: what B2 holds NOW.
rclone lsjson -R --files-only --no-mimetype "B2:$B2_BUCKET/cloudinary" 2>/dev/null \
  | jq -c '[.[] | {path: ("cloudinary/" + .Path), bytes: .Size, modified: .ModTime}]' > "$OUT" || echo '[]' > "$OUT"
echo "   B2 cloudinary/: $(jq 'length' "$OUT") files"
if [ "$FAIL" -ne 0 ]; then echo "Cloudinary backup incomplete ($FAIL failed)"; false; fi
