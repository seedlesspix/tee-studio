# Storage backup

Every file in Supabase Storage (all seven buckets: the Art Library, fonts, garment mockups and
swatches, order previews and exports, the few customer uploads that land in Supabase, and the Shopify
project's pet photos) is copied every night to a Backblaze B2 bucket. Supabase's daily database
backups do not include these files. Built 2026-10-29, modelled on quote-builder's backup.

## What it does not cover

- ~~**Cloudinary.**~~ **Covered since 2026-12-01 (Part 2).** Every asset in the Cloudinary account (customer
  upload originals, their AI/PSD/HEIC files, remove-background cutouts) is copied into the same bucket under
  `cloudinary/` and is never deleted there, so a deletion in Cloudinary cannot reach the backup. The nightly
  log's `cloudinary_refs=… cloudinary_ok=… cloudinary_missing=…` says whether every upload the database points
  at is in the backup; **`cloudinary_missing` above 0 is the thing to act on.** Needs the two Cloudinary
  secrets (setup step 7); without them the step says "not configured" and the old gap line is printed.
- **The database.** Supabase (Pro plan) backs it up daily: dashboard → Database → Backups.
- Vercel environment variables, GitHub secrets, anything in Shopify. Keep copies in a password manager.

## What to check, and when

After any change to the backup (workflow, script, keys, secrets):
1. Run it by hand: GitHub → Actions → Storage backup → Run workflow.
2. Wait for it to finish. It should be green and end with BACKUP OK.
3. Check healthchecks.io shows a fresh ping.
If it's red, send the error lines to Claude Code. Never send keys.

Every night (automatic, nothing to do):
- healthchecks.io emails you if a nightly run is missed or fails.
- GitHub emails you if the workflow fails or its file is invalid.
Act on either email the same day.

Once a month (calendar reminder):
1. In Backblaze, open manifest/manifest.csv and find any recent file.
2. Download that file from files/ and open it. If it opens, the backup works.

Every 60 days:
- GitHub pauses scheduled jobs in a repo with no commits for 60 days. healthchecks.io will email
  you if that happens. To restart it, GitHub → Actions → Storage backup → Enable workflow.

When a key is replaced or expires:
- Update the matching GitHub secret, then do "After any change" above.

## What runs

- `.github/workflows/storage-backup.yml`: every night at 08:30 UTC (3:30 AM Chicago in summer,
  2:30 AM in winter; GitHub schedules in UTC) and whenever someone presses **Run workflow** on the
  Actions tab. It installs a pinned rclone and runs the script below. A couple of minutes at today's
  size (about 700 MB, 1,900 files). Until the secrets exist it stops cleanly with "not configured yet".
  **Run workflow** also offers two inputs for rare occasions, both empty/off normally: **purge deleted
  before** (a day, `YYYY-MM-DD`: a one-off deletion of the `deleted/<date>` folders dated before it) and
  **allow mass change** (tick it when a run is expected to change more than a quarter of a bucket, e.g.
  after you re-export a whole mockup library — otherwise the script refuses, see below).
- `scripts/storage-backup.sh`: asks Supabase which buckets exist (a new bucket is covered automatically;
  an empty answer fails the run), then `rclone sync` from Supabase Storage's S3-compatible endpoint to
  B2, bucket by bucket. Only new or changed files are copied: a file is copied when it is newer in
  Supabase than the copy in B2 (rclone's `--update` with the server's modification time — the pairing
  rclone documents; see "2026-12-01" below for what happened without it). Before each bucket a dry run
  counts what would change; **more than a quarter of the bucket (and more than 100 files) stops the run**
  unless "allow mass change" was ticked. A file Supabase no longer has is moved, not deleted: into
  `deleted/<date>/` in B2, where it stays 30 days. Then every Cloudinary asset is copied into
  `cloudinary/` (only what is missing or changed; never deleted there). Then it lists
  every file it saw, sends that list to the app, writes the manifest the app answers with beside the
  files, compares B2's file count and bytes with Supabase's for every bucket and fails if B2 is short,
  prunes what is older than 90 days, and pings healthchecks.io.
- `.github/workflows/storage-inspect.yml` + `scripts/storage-inspect.sh` (2026-12-01): **"Storage backup —
  inspect"**, a READ-ONLY job you run from the Actions tab when the B2 bucket looks bigger than it should.
  It prints where the space is: by top-level folder (files/ deleted/ manifest/), files/ by Supabase bucket,
  deleted/ by day, the bucket's lifecycle rules, ALL versions vs current versions (B2 bills for every
  version of a file, so an in-place overwrite leaves the old version behind unless the bucket's lifecycle
  rule is "Keep only the last version"), the largest objects under deleted/, and the latest manifest's
  bytes by bucket and state. It never syncs, deletes or changes a setting. Paste its output to Claude
  Code; it contains no secrets. Background: on 2026-12-01 the bucket showed 10.3 GB while Supabase held
  about 0.77 GB of live files, which put it over B2's free 10 GB.
- `app/api/backup/manifest`: answers a CSV of every file with what owns it, as the database knows it:
  bucket, path, size, date, state, kind, label, the owning row's id, status, customer. Labels read like
  "Art · T1801 Bucktown Chicago", "Unisex Cotton T · Red · front mockup", "Order #16987 · Unisex
  Cotton T", "Saved design · Reunion 2026 · …", "Pet photo · #1001 · pet-portrait-hat". The state is
  `ok` (file present and owned), `orphan` (file present, nothing points at it; the cleanup jobs delete
  rows but never files, so these pile up and are harmless), or `missing` (a row points at a file that
  is gone; the log says NOTE when there are any). Customer names appear only on paid orders; never
  email, phone or address. Guarded by `Authorization: Bearer BACKUP_MANIFEST_SECRET`.

The layout in the B2 bucket:

```
files/<bucket>/<path>                  every bucket as it is, same paths as Supabase
cloudinary/<type>/<public_id>.<ext>    every Cloudinary asset (type = image / raw / video), never deleted
deleted/2026-11-03/<bucket>/<path>     what Supabase no longer had on that day, kept 30 days
manifest/manifest.csv                  the newest path-to-design list
manifest/history/manifest-<date>.csv   one per run, kept 90 days
```

## One-time setup

Never put any of these values in the repo or in a chat. They live only in the dashboards named below.

### 1. The Supabase S3 access key

1. Supabase dashboard → project **tee-studio** → **Project Settings** (the gear) → **Storage**.
2. Under **S3 Connection**, make sure **Enable connection via S3 protocol** is on. The **Endpoint**
   should read `https://yatiairlyensmcwbpldx.storage.supabase.co/storage/v1/s3` and the **Region**
   `us-west-2`. If the dashboard shows something else, tell Claude Code; the script takes
   `SUPABASE_S3_ENDPOINT` and `SUPABASE_S3_REGION` from the environment when they differ.
3. Under **S3 access keys** → **New access key** → description `GitHub storage backup` →
   **Generate**. Copy the **Access key ID** and the **Secret access key**. The secret is shown once;
   if it is lost, delete the key there and make a new one.
4. This key reads and writes every bucket in the project (pet-photos included) and is not subject to
   the app's policies. It is for this job only; the script only ever reads from Supabase. If it is
   ever exposed, delete it on the same page and make a new one; the backup then needs the new values
   in GitHub.

### 2. The B2 bucket and key

- A new **private** bucket of its own, for example `tee-studio-storage` (not quote-builder's). In its
  **Lifecycle Settings** choose **Keep only the last version of the file**: the backup keeps its own
  90-day history under `deleted/`, so B2's file versioning is not needed and would only grow.
- A new application key **limited to that bucket** with read and write (list, read, write and delete
  files: the job moves deletions and prunes old ones). Its **keyID** and **applicationKey** go into
  GitHub below.

### 3. The healthchecks.io check

A new check of its own (not quote-builder's), period **1 day**, grace time **3 hours** (GitHub can
start a scheduled run up to an hour late). **Seen in practice (Dec 2026): GitHub started the 08:30 UTC run 9–12 hours
late on several days** (Dec 4–8 runs began 17:00–20:40 UTC). Each late start trips the 3-hour grace, so you get a
"down" email from healthchecks.io and an "up" email when the run finally succeeds — those pairs are lateness, not a
backup problem. If they annoy, raise the grace time to ~16 hours; only a GitHub "All jobs have failed" email means a run
actually failed. Copy its ping URL, `https://hc-ping.com/…`. The job pings
`…/start` when it begins, the URL itself on success and `…/fail` on failure.

### 4. The manifest secret

Make a random string on the Mac, in Terminal:

```
openssl rand -hex 32
```

Put the same value in two places:

- Vercel → project **tee-studio** → **Settings** → **Environment Variables** → add
  `BACKUP_MANIFEST_SECRET`, environment **Production**, tick **Sensitive** → Save, then
  **Redeploy** the latest production deployment so the app picks it up.
- GitHub, as the secret `BACKUP_MANIFEST_SECRET` (next section).

### 5. GitHub secrets and the variable

GitHub → the repo `seedlesspix/tee-studio` → **Settings** → **Secrets and variables** → **Actions**.

On the **Secrets** tab, **New repository secret**, one for each:

| Name | Value |
|---|---|
| `SUPABASE_S3_ACCESS_KEY_ID` | the Access key ID from step 1 |
| `SUPABASE_S3_SECRET_ACCESS_KEY` | the Secret access key from step 1 |
| `B2_KEY_ID` | the B2 application key's keyID |
| `B2_APPLICATION_KEY` | the B2 application key itself |
| `BACKUP_MANIFEST_SECRET` | the random string from step 4 |
| `HEALTHCHECKS_PING_URL` | the check's ping URL from step 3 |
| `CLOUDINARY_API_KEY` | step 7 — the Cloudinary access key (Part 2) |
| `CLOUDINARY_API_SECRET` | step 7 — its secret |

On the **Variables** tab, **New repository variable**:

| Name | Value |
|---|---|
| `B2_BUCKET` | the B2 bucket's name |

### 6. The first run

Actions tab → **Storage backup** → **Run workflow** → branch `main` → **Run workflow**. Open the run
and watch the log: `buckets: clipart customer-uploads design-exports designs fonts garment-swatches
pet-photos`, the sync lists every file as copied the first time, then one `Supabase: N files …
B2: N files` line per bucket and `BACKUP OK`. The B2 bucket then holds `files/` and `manifest/`, and
the healthchecks.io check shows a ping. Every later run copies only what is new or changed.

Watch the second and third runs too: if they re-copy hundreds of files that did not change ("Copied
(replaced existing)" for files nobody touched), the time comparison is misbehaving and Claude Code
should switch the compare rule. quote-builder hit that once.

## Restoring one file

Find the file's path. The quickest way is `manifest/manifest.csv` in B2 (open it in Numbers or
Excel; the label column names the art item, template, order or saved design beside each path), or
the admin / the Supabase dashboard's Table Editor (the row's URL ends in the path).

Either way works:

- **In the two dashboards.** In B2, browse to `files/<bucket>/<path>` and download it. In Supabase →
  **Storage** → the bucket, open the path's folder and upload the file **under its original name**
  (rename the download first if the browser changed it). The art tile, mockup or order preview shows
  it again at once, because its row never stopped pointing at that path.
- **With rclone on the Mac** (`brew install rclone`, then once: `rclone config` with a remote `supa`
  of type `s3`, provider `Other`, the endpoint, region and an S3 key from step 1, path style on; and
  a remote `b2` with the B2 key), one command:

  ```
  rclone copyto b2:<bucket>/files/<bucket-name>/<path> supa:<bucket-name>/<path>
  ```

A file deleted on purpose is under `deleted/<date>/<bucket-name>/<path>` for 90 days; copy it from
there the same way.

## Restoring everything

1. Get the database back first: Supabase dashboard → **Database** → **Backups**, or, in a new
   project, apply every migration in `supabase/migrations/` in order. (Buckets that no migration
   creates must be made by hand in Storage first, with the same names and public setting: clipart,
   fonts, garment-swatches, design-exports, customer-uploads, designs, pet-photos.)
2. In the new project, enable S3 and make an S3 access key (step 1 above).
3. Copy every bucket back under its original paths, one command per bucket:

   ```
   rclone sync b2:<bucket>/files/clipart supa:clipart --fast-list -v
   ```

   Nothing in the database needs editing: the rows point at the same paths.
4. Check: `rclone size b2:<bucket>/files/<bucket-name>` and `rclone size supa:<bucket-name>` agree
   for each bucket, and the Art panel, a template's mockups and an order preview show their files.
5. Point the backup at the new project: new S3 key values in GitHub, and the new project's endpoint
   if the project ref changed.

## How you would know it stopped

- GitHub emails the repo's owner when the scheduled run fails.
- healthchecks.io emails when a night passes with no ping. That also catches the job not running at
  all: GitHub pauses scheduled workflows in a repo with no commits for 60 days (the Actions tab then
  shows a banner with an Enable button).
- The run itself fails when B2 holds fewer files or bytes than Supabase for any bucket, or when
  Supabase answers with no buckets.
- Once a month, restore one file as a drill, by either route above.

### 7. The Cloudinary key (Part 2, 2026-12-01)

Cloudinary console → **Settings** → **Access Keys** → **Generate new access key**. Copy the **API Key** and
**API Secret** into the GitHub secrets `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` (section 5). The
cloud name is public (it is in every upload URL) and is built into the script. The first run copies the
whole library once (Cloudinary counts that as bandwidth); after that only new uploads move. Added by Denise
on 2026-12-01.

## 2026-12-01: when the bucket filled up

What happened: the sync compared files by the server's modification time **without rclone's `--update`
flag**, which rclone documents as "all files modified at any time other than the last upload time are
uploaded again". So every night the job re-copied the whole library and parked the previous copy under
`deleted/<date>/` — fifteen nights, 600 MB each — until the free 10 GB cap was hit on Nov 14. B2 then refused
writes and **the backup failed every night from Nov 15 to Dec 1**. Live files were only 704 MB the whole time.

What changed: `--update`; `deleted/` kept 30 days instead of 90; a tripwire that refuses a run which would
change more than a quarter of a bucket (so a bug of this shape can never refill the bucket — a real bulk
re-export needs "allow mass change" ticked); the space by folder printed in every log and in the
healthchecks ping; the read-only **Storage backup — inspect** workflow for the next time something looks
big; and the one-off **purge deleted before** input, used once on 2026-12-01 to remove the fourteen
duplicate day folders (the Nov 14 one was kept a month as the one historical snapshot). Separately, with
Denise's approval, 792 export files of abandoned test orders (353 MB, April–November) were deleted from
Supabase's `design-exports` bucket — files no order row pointed at; completed orders are never deleted, so
none of them could have been order artwork.

Two things the recovery runs taught (both now handled by the script): **B2 keeps enforcing its cap for a
while after a purge** — the first run after deleting 8.5 GB was still refused with `storage_cap_exceeded` a
minute later, so step 0.6 now writes a one-line test file first and stops with a plain "wait 15–30 minutes"
message instead of failing mid-sync; and a `grep` that finds nothing exits 1, which under the script's strict
mode ended a run that was otherwise fine — every informational grep is wrapped so it can't.

**First clean run — 2026-12-01, 3:56 PM Chicago, with "allow mass change" ticked once** (the orphan purge, the
Dad Hat moves and the Nov 30 re-exports all landed in one go): every bucket matched Supabase exactly (7 buckets,
1,215 files), Cloudinary's whole account copied (269 files, 459 MB), and the bucket ended at **1,864 MB all
versions** — `files/` 419 MB, `cloudinary/` 459 MB, `deleted/` 977 MB (the kept Nov 14 snapshot plus the day's
moves; it ages out over 30 days), `manifest/` 5 MB. Steady state is therefore under 1 GB.

If the bucket ever looks too big again: run **Storage backup — inspect** first and read where the space is.
Never delete under `files/` or `cloudinary/` by hand.
