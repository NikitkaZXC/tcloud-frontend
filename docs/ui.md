# Interface: pages and features

What the user sees and where it is in the code. For the mechanics of queries and settings see
[data-flow.md](data-flow.md), for uploads and tasks [uploads-and-tasks.md](uploads-and-tasks.md), for style
[theming.md](theming.md).

## General rules

- **Permissions** are not duplicated in the frontend: buttons are visible to everyone, and a backend refusal (`403`)
  arrives as a notification. Only what is unavailable to a role as a whole is hidden: storage and user management
  (admin), Telegram (root).
- **Names instead of ids** (`src/lib/names.ts`): storage and file uuids are never shown, only the file name (for an
  archive, the archive name) and the path "Storage › folder › subfolder" (`humanPath`, `taskTitle`, `storageName`;
  without a name, "storage"). "Channel unavailable" is shown only for an explicit `available === false`
  (`isUnavailable`).
- **Encryption**: encrypted files have a lock in the listing and the file card; `size` in the API answer is the size of
  the original file.
- **Downloads** are plain links `/api/files/{id}/download` and `/api/tasks/{id}/archive` (the cookies go along on their
  own). The photo/video/audio preview in the file card loads from the same place, only when the card is opened.
- **Dates**: tables, tiles, search, tasks, users, sessions, keys and devices use short dates (`formatShortDate`:
  `Intl.DateTimeFormat` short/short without seconds, cached per language), the full date with seconds in `title`; a
  full date is visible only in the file card.
- **Phones**: no horizontal scroll from 360 px; on touch screens buttons, fields and menu items are ≥ 44 px
  (`pointer: coarse`), checkboxes have a larger hit area; in the file list columns collapse and file actions move to a
  "…" menu; dialogs are full screen, confirmations at the bottom; `safe-area-inset` is respected.

## Sign-in

`/login` (`pages/login.tsx`): autofocus on the login (`maxLength` 64, like the backend), show/hide password, a Caps Lock
warning, the button is disabled during the request. `POST /api/auth/signin` errors are translated by `code`
(`describeError` in `src/lib/auth.ts`): `invalid_credentials`, `account_locked` (after `JWT_MAX_FAILED_LOGINS` wrong
passwords), `rate_limited` (attempt limit per IP), `user_blocked`, `user_pending` (a self-registered account with the
right password that an admin has not approved yet: "waiting for administrator approval", no cookies). Logins are
case-insensitive on the backend. A «Sign up» link leads to `/register`. For `account_locked`/`rate_limited` the backend
sends `retry_after` (s): a countdown, and the button stays disabled until it ends. The sign-in and refresh flow is in
[architecture.md](architecture.md#auth-and-session-refresh).

## Registration

`/register` (`pages/register.tsx`, lazy, outside `Layout`, same card as sign-in: `AuthShell`, `PasswordInput`,
`AuthError`, `AuthSwitch` from `pages/login.tsx`). Client checks mirror the backend: login `[A-Za-z0-9_.-]{3,64}`
(`pattern`, hint under the field), password 8–256. Submit runs `register` (`lib/auth.ts`):

```mermaid
flowchart TD
    submit["submit"] --> ch["GET /api/auth/register/challenge<br/>{challenge, difficulty, expires_at}"]
    ch --> solve["solveInWorker (lib/pow.ts)<br/>Web Worker: SHA-256(challenge:n), n = 0,1,2… in batches of 2048<br/>until difficulty leading zero bits"]
    solve --> exp{"expired and first try?"}
    exp -- yes --> ch
    exp -- no --> post["POST /api/auth/register<br/>{login, password, challenge, solution}"]
    post -- 202 --> done["«Awaiting approval» panel"]
    post -- "pow_invalid / pow_expired / pow_reused, first try" --> ch
    post -- other error --> err["inline error (+ countdown on 429)"]
```

The challenge is opaque; the solution is a decimal counter. The button shows a busy lamp and «Checking…» while the
worker runs (~131k hashes at the default difficulty 17); leaving the page aborts it (`AbortController`, the worker is
terminated). Without `Worker` (tests) the same `solve` runs on the main thread. `crypto.subtle` needs a secure
context (HTTPS or localhost). The backend answers the same `202` for a new login, a taken one and a full approval
queue, so the page always shows «Request sent» on `202` and never says whether a login exists (no `login_taken`,
`registration_throttled` or `registration_closed` handling). Errors are inline, never toasts: `rate_limited` (429 with
a countdown), `validation_error`, `pow_*` after the one automatic retry.

On `/account` the password change form is hidden for root: root's password comes from the backend's `ROOT_PASSWORD`
(`POST /api/auth/password` answers root with an error).

Sessions (`components/sessions.tsx`, `SessionsCard`): each row shows the user agent as "browser · system"
(`deviceName` in `lib/devices.ts`, regexes, no dependency; a non-browser keeps its tool name, the raw string is the
tooltip), IP, signed in, last active and a "This device" badge, with "End" per session. On `/account`: "End all
others" (confirmation, `DELETE /api/auth/sessions` → `{revoked}`, toast with the count) and "Everywhere"
(`POST /api/auth/logout/all`). Root sees the same card on `/users/:id` (`GET /api/users/{id}/sessions`, "End" =
`DELETE /api/users/{id}/sessions/{session_id}`). Session ids change on every refresh, so the list is never cached
(`staleTime` 0) and is refetched after every "End", also when it fails (a stale id answers `404`).

## Telegram sign-in

`/telegram` (root): a "1 / 3 → 2 / 3 → 3 / 3" wizard over the `api`, `upload`, `download` sessions (the backend needs
three separate sign-ins, `tcloud-backend/docs/flows/auth.md`). State comes from `GET /api/telegram`; authorized steps
are marked and skipped, and the next step starts on its own (`nextSession`/`activeSession`). A step offers a QR code
(requested at once, `POST /api/telegram/{session}/qr`, and again when `expires_at` passes or sign-in fails with
`login_expired`, see `qrExpired`; every automatic request first refetches `GET /api/telegram` and is dropped when
the session is already authorized or at `password`, so a QR scanned just before expiry keeps its 2FA step) or a code by phone number (`/code`, `/sign-in`), then the 2FA password (`/password`)
if needed. `flood_wait` shows a countdown by `retry_after`. Signing a session out is in the step row; below are the
devices and the system health rack.

The QR code is rendered locally (`qrcode.react`): the sign-in token must never be given to external generators. The
center holds the logo (`favicon.svg`, 22 %, `excavate`, error correction `H`), always black on white
([theming.md](theming.md#logo)).

## Navigation

- **Sidebar** (`components/layout.tsx`): Dashboard, Storages (the list from `GET /api/storages` right under the item,
  each with a pixel storage icon with read/write lamps), Trash (right under the storages list, with the entry count from
  `GET /api/trash?limit=1` → `total` as a badge), Tasks, Settings; the "Administration" group (Users for
  admin/root, Telegram for root): a dotted divider and an 11 px uppercase label (`role="group"`, not clickable), only
  the divider in the collapsed panel. The active item has a frame that moves between items (its position comes from
  the element with `aria-current`). The panel collapses into a column of icons (`tcloud.sidebar`). The profile is a
  tile at the bottom: login, role, account, theme, language, sign-out. On a narrow screen the panel is a drawer (Radix
  Dialog) with a search button in the header; on desktop a "CTRL K" hint sits in the corner.
- **Uploads indicator and panel** (`components/uploads.tsx`): under the search button (and as an icon in the mobile
  header) `UploadsButton` shows while anything is sending, paused, queued/running, failed or cancelled: a busy LED and
  the item count; with paused or failed items the LED turns red, the button is red and its label says "N need
  attention". It opens `UploadsDialog` (one shadcn `Dialog` mounted in `Layout`, opened by the `tcloud:uploads` window
  event, `openUploads` in `lib/commands.ts`; the "N unfinished uploads" toast opens it too) with every upload of the
  user, whatever folder is open: file name and its folder (`humanPath`), step, bar, phase chain, speed, per-item cancel,
  "Cancel all", "Pick file" to resume a paused chunked upload, errors and the "Forget" cross. A queued/running task (bytes already
  on the server) adds "On the server — you can close the tab" to its row; only items still sending keep the close
  warning. The upload state is
  module-global (`lib/upload.ts`, `lib/tasks.ts`), so navigating between folders never cancels an upload.
- **Clearing tasks** (`/tasks`, `ClearTasks` in `pages/tasks.tsx`): "Clear finished" only forgets finished tasks in
  this browser; the "Clear" menu deletes them on the server with `DELETE /api/tasks?status=…` (repeated `status`,
  `clearTasksUrl` in `lib/tasks.ts`): "Failed" (`failed`), "Cancelled" (`cancelled`), "All finished"
  (`failed`+`cancelled`+`done`, also removes ready archives, so it goes through `Confirm`). Root also gets an "All
  users" checkbox in the same menu (`all_users=true`, every item then confirms; `403` surfaces for others). Success →
  toast with `deleted`, invalidates `task`, `task-counts` and `batch`; deleted tracked ids come back as 404 and
  `TaskWatcher` forgets them. Errors via `useAction` (`422`/`403` mapped by `errorMessage`, `429` by the shared toast).
- **Command palette** (`Ctrl/Cmd+K` or a button, `components/command-palette.tsx`): pages, storages, subfolders of the
  current listing (from the cache), file and folder search through the API, and folder actions (upload files/folder/by
  URL, new folder, archive) via the `tcloud:folder-action` window event (`src/lib/commands.ts`). `combobox` +
  `listbox`, arrows/Home/End/Enter. From two characters it searches all storages (8 files plus folders; a file opens
  its card, a folder navigates) and adds an "All results" item. Commands match in both languages (`keywords`, `tAll`).
- **First-run checklist** (dashboard, root, `src/lib/onboarding.ts`): "Sign in to Telegram (3 sessions) → Create a
  storage → Upload the first file"; the checks come from `GET /api/telegram`, `GET /api/storages` (`files`) and tracked
  tasks (an upload finished in this browser counts too). It hides when everything is done, or via its cross
  (`tcloud.onboarding.dismissed`).

## Search

`components/search-bar.tsx`, the `/search` page (`pages/search.tsx`), logic in `src/lib/search.ts`.

- A bar above the content of every page and a "This folder / Storage / Everywhere" scope (defaults: the current
  folder, the storage at a storage root, everywhere outside folders; the scope from a folder is kept in the `in`
  parameter). `/` focuses the bar, `Esc` clears it.
- Input waits 300 ms and opens `/search`; the text and filters live in the URL (`q`, `in`, `scope`, repeated `kind` and
  `mime`, `size_min`/`size_max` in bytes, `from`/`to` as days, `enc=1`, `sort`, `order`): the link can be shared and
  "back" works (typing replaces the history entry, changing filters adds one).
- The request is `GET /api/files/search` (`searchQuery`: `path` from the scope, dates as whole local days in ISO,
  `limit` 50, "Show more" loads the next page by `offset`; `useSearch` is a `useInfiniteQuery`; a file that shifted
  between pages because of new uploads is shown once, as `foundFiles` removes duplicates by `uuid`). Without text and
  filters no request is sent (`hasCriteria`; the backend would answer `422 empty_search`).
- Filters (collapsible, collapsed on phones): type as chips (several), format as a checkbox list (up to 50) from
  `GET /api/files/search/mimes?path=` with file counts, size from–to in KB/MB/GB, modification date (`updated_at`),
  "encrypted only", sort (relevance/name/size/date, ▲/▼). The backend sets the order by `lang` = the UI language (ICU
  name comparison across pages); the client does not re-sort.
- Results: matching folders first (the backend returns them only on the first page and without filters), then files
  with a thumbnail, the name (opens the card), the location "Storage › folder" (`foundLocation`, click to navigate),
  size and date.
- There is no name filter inside a listing: search with the "This folder" scope also looks in subfolders.

## Folder listing

`components/folder-view.tsx`, logic in `src/lib/files.ts`, columns in `src/lib/columns.ts`.

- **Pages**: by `interface.page_size` (20/50/100/200, default 20; "Settings" → "Interface" → "Files per page"). The
  first page loads at once, the next ones on scroll (`useInfiniteQuery`,
  `GET /api/folders?…&limit=<page_size>&cursor=<next_cursor>`; a sentinel in an `IntersectionObserver` with a 600 px
  margin, "Loading…", a "Show more (N)" button for the keyboard and browsers without `IntersectionObserver`; after a
  next-page error (`isFetchNextPageError`) the sentinel is no longer observed, so requests do not loop, and only the
  button remains).
- **Sorting** happens on the backend (`sort_by`, `sort_order`, `folders_first`, `lang`), like Windows Explorer: click
  "Name", "Type", "Size", "Modified" (`updated_at`), "Uploaded" (`created_at`), click again for the reverse order, ▲/▼
  and `aria-sort`; in the tile view and on phones there is a sort menu. Names use ICU natural order by `lang` (file2 <
  file10, case-insensitive; in the Russian UI Cyrillic comes before Latin, in the English UI the other way round), equal
  sizes and dates fall back to `id`. "Folders first" is a toggle (on by default). Changing the sort or page size starts
  from the first page again; after an upload/delete/rename/task the loaded pages are refetched and the scroll stays.
  The choice is stored in `interface.sort_by`/`sort_order`/`folders_first` and changes only inside a folder.
- **Columns**: type is the extension ("folder" for a folder); subfolders show size and file count (`size`, `files`; a
  subtree sum, readable files only); the current folder shows `size` and `total_files` of the first page next to the
  breadcrumbs (`listingTotals`; cursor pages have `null` totals). "Name" takes the free width (cut with an ellipsis,
  full name in `title`). Widths change by dragging the header border (pointer events), a double click fits the widest
  content, and from the keyboard there is a `role="separator"` handle (←/→ by 11 px, with Shift by 44 px); limits:
  name 160, others 48, at most 2000 px; wider than the screen scrolls horizontally inside the table container. Widths
  are saved after release (keys after 500 ms) to `interface.file_columns`; "Reset column widths" is in the view menu;
  below 640 px the widths are not applied. Which columns are shown depends on the table's own width (`fitColumns`,
  the panel's `ResizeObserver`): in order size → "Modified" → "Uploaded" → type, while the default widths fit; below
  `sm` only the name.
- **View** "list/tiles" is `interface.folder_view`. Tiles use `repeat(auto-fill, minmax(18rem, 1fr))`: columns follow
  the content width, not the screen.
- **Thumbnails** (`Thumb`, `thumbUrl` in `src/lib/thumbs.ts`): `GET /api/files/{id}/thumb?v=<updated_at>` (a JPEG ≤
  320 px from the Telegram message; `v` busts the browser cache after `replace`) in tiles, as a small square in rows,
  in search, and as the video poster in the card. For photos, videos, animations and documents, encrypted ones too,
  not for audio; `loading="lazy"`, `image-rendering: pixelated`. An error (`404 thumbnail_not_found` is normal for
  documents) silently falls back to the `kind` icon, and the URL is not requested again until the tab reloads (a module
  `Set` in `thumb.tsx`). The full photo from `/download` is never loaded in the listing.
- **Selection**: checkboxes (look in [theming.md](theming.md#tile-selection)), Shift for a range (`selectRange`),
  "Select all" and `Ctrl/Cmd+A` take the loaded rows, the toolbar says "N of M selected" (M = `total_folders +
  direct_files`). Actions: "Delete" (one `DELETE` per file/folder) and "Download as archive".
- **Archives**: "Download folder" is in the subfolder menu and above the listing
  (`POST /api/folders/archive?path=&format=`); an archive of the selection is `POST /api/folders/archive/selection`
  (`{files: [uuid], folders: [path], format, priority}`, `selectionPayload` in `src/lib/archive.ts`), all from one
  storage. Zip by default, the other formats in a submenu. When the task is done, `TaskWatcher` shows a notification
  with a "Download" button (`/api/tasks/{id}/archive`). Errors (`empty_selection`, `too_many_items` with `limit` for
  selection items or files after expanding folders, `too_large` with `limit` in bytes, `storage_mismatch`, `forbidden`,
  `*_not_found`, `telegram_unauthorized`, `insufficient_storage`, `body_too_large` for a selection body over 1 MiB with
  thousands of long paths; `archive_in_progress` when the user already has an archive being built) get readable
  phrases (`archiveError`). At a storage root the frontend sends `name` "<storage>-selection" (`archiveName`), otherwise
  the backend would name the archive by uuid; `taskTitle` everywhere replaces the storage uuid in an archive name with
  its name. Both buttons show for everyone who opens the folder, grantees included (no client permission check: a
  read grant is enough on the backend, anything else surfaces as `403`).
- **Keys**: `/` search, `Ctrl/Cmd+A` select all, `Esc` clear the selection, `Del`/`Backspace` delete the selection
  (with confirmation). Copy the path and the download link with a button in the row and in the file card.
- **Upload menu**: the folder toolbar has one "Upload" button (`UploadMenu` in `components/folder-view.tsx`, a shadcn
  `DropdownMenu`, keyboard: Enter/Space/arrows) with "Files…" (file picker → `UploadDialog`), "Folder…"
  (`webkitdirectory`), "From link…" (`UrlUploadDialog`) and "Torrent…" (`TorrentDialog`); there are no separate
  toolbar buttons for them. Drag and drop onto the folder still takes files and folders together; Ctrl+K keeps its
  upload actions. The empty-folder panel keeps its "Upload files"/"Upload folder" buttons.
- **Folder uploads**: "Folder…" in the upload menu (`webkitdirectory`) and drag and drop (`src/lib/dir-upload.ts`) keep the
  relative path in `path` (`tcloud/<storage>/<folder>/a/b/file.jpg`); the backend creates missing folders, and empty
  folders are not uploaded. Ctrl+V in a folder uploads files from the clipboard. Nothing about uploads is rendered
  above the listing: they live in the sidebar uploads panel. Details in [uploads-and-tasks.md](uploads-and-tasks.md).

## Settings

`/settings` (`pages/settings.tsx`, store `src/lib/settings.ts`, mechanics in [data-flow.md](data-flow.md#settings)).
Every change is saved at once (no "Save" button), except the webhook URL: it is saved with a button, and errors
(`422 unsafe_url`, `validation_error` with `loc` `webhook_url`) show under the field (`settingsError`). Under the URL is
"Show signing key" (`GET /api/account/webhook-secret` → `{user_id, secret}`, 64 hex; kept only in component state,
"Hide" and leaving the page forget it) with copy and an explanation: `X-Tcloud-Signature: sha256=HMAC-SHA256(key,
X-Tcloud-Timestamp + "." + raw body)`, the owner in `X-Tcloud-User`, reject timestamps more than 5 min off and repeated
signatures (backend `docs/background-tasks.md`, "Verifying the signature"). "Reset to defaults" sends a `DELETE` after confirmation.

Groups:

- **Uploads**: how to send, encryption, name conflicts, priority, unscannable files; for root, previews of encrypted
  files for everyone (`uploads.previews`), antivirus scanning for everyone (`uploads.antivirus`, off = every upload is
  accepted unscanned with the warning `scan_skipped`, the upload dialogs hide "Skip antivirus scan") and the maximum file size `uploads.max_file_size` in MiB with a "Save"
  button (`NumberSetting`, also used for `webdav.max_uploads` and `torrents.*`) (0 or empty means no limit; larger files get `413 too_large` with the limit).
- **Telegram guard** (root only, `GuardSettings` in `components/guard.tsx`): the account-wide limits of
  `PATCH /api/telegram/guard/config` (messages/deletes/edits/reads per minute, new channels per day, download slots,
  daily upload volume per user in GB, background slowdown, cool-down, account-wide pause, breaker thresholds), each with
  its range as a hint (`GUARD_FIELDS`); one "Save" sends only changed fields (`configPatch`), out-of-range values are
  `422 invalid_guard_config`. Below: key account-safety advice in RU/EN (real SIM, two-step verification, Premium,
  stable sessions and IP, no other clients, no bulk deletes, @SpamBot) and a link to the backend
  `docs/account-safety.md`.
- **Torrents** (root only, `torrents.*`, each a number with "Save"): largest torrent (MiB, 0 = disk only), files per
  torrent (1–10000), unfinished torrents per user and on the server (0 = unlimited), stall, metadata and choice timeouts
  in minutes, largest `.torrent` file (KiB, ≤ 16384). Meaning in `tcloud-backend/docs/flows/torrents.md`.
- **Archives**: format, priority. **Telegram**: `telegram.chat_folder` puts storage channels into a "TCloud" chat folder
  (turning it off deletes the folder, the channels stay). **Network drives** (root only): the switch `webdav.enabled` on top
  (off turns drives off for everyone, invalidates `['account']`; passwords are kept) and, only while it is on,
  `webdav.max_uploads`, WebDAV upload bodies one user may stream at once (1–64, default 4; more get `503 dav_busy`). **Extras** (`fx_*`), **Webhooks**.
- **Interface**: theme, language, start page, folder view, files per page, task filter, animations, delete
  confirmation.
- **Trash**: `trash.enabled` (default on) and `trash.retention_days` (1/7/30/90, default 30). The hint says the
  storage owner's setting applies to every delete in their storages, whoever deletes.

How they apply:

- Upload dialogs (files, drag and drop, Ctrl+V, folders, URLs, torrents) take values from `uploads` (`uploadOptions`) and change
  only for that upload; archive menus put `archives.format` first and send `archives.priority`.
- Only admin and root can choose `high` priority (`isAdmin`): for others the "high, admins only" item is disabled in
  settings, the upload dialog and on Tasks. A `high` saved earlier by a `user` is silently lowered to `normal` by the
  backend.
- «Accept unscannable files» (`uploads.allow_unscannable`) and the per-upload «Skip antivirus scan» (`skip_scan`) are
  admin/root only (`isAdmin`): hidden in settings and the upload dialogs for others, and `uploadOptions(uploads, admin)`
  sends `allow_unscannable: false` for a `user` even if an old setting says `true` (the backend answers a `user` who
  sends either flag with `403 scan_bypass_forbidden`).
- `/` and unknown addresses lead to `start_page` (`startPath`); sign-in returns to the original page or to `/`.
- `tasks_filter = active_and_failed` hides done and cancelled tasks on Tasks (the "All / Active and failed" toggle there
  saves the setting) and in the dashboard's "Activity" (`visibleTasks`).
- `confirm_delete = false` deletes a file or folder without asking; deleting several selected items is always
  confirmed, as is deleting storages, users, keys and sessions.

## Dashboard

`/dashboard` (the default start page, `pages/dashboard.tsx`, logic in `src/lib/dashboard.ts`). Only data the API
already returns.

- **Totals** (`summary`): large pixel numbers for files and size (the sum of `files`/`total_size` from
  `GET /api/storages`, `null` not counted), storages, running tasks.
- **Previews** (`previews`): count and size (the sum of `preview_count`/`preview_bytes`, `previewTotals`); the block is
  absent while the backend does not return the fields, and for everyone while root has previews off
  (`previews_enabled: false` in `GET /api/account`). Root sees "Clear" (confirmation, `DELETE /api/files/previews` →
  `{cleared, bytes}`, a "Deleted N previews · X" notification, `storages` and `account` refresh; `404`/`405` from an
  old backend is a readable error), the only place to clear them.
- **Channels** (`channels`): the limit ring (`channelUsage`: `channels_used` from `GET /api/account` against
  `channels_limit`, otherwise 500, 1000 with Premium; `channels_used: null` shows the storage count labelled "total
  channels: no data"), the Premium and part size rings (`file_limit` is the size of one Telegram message; the backend
  stores large files in parts, so it does not limit uploads). `GET /api/account` is always `200`; before Telegram
  sign-in `telegram_connected: false` and the other fields are `null`, shown as "Telegram not connected", with the
  Premium and part rings hidden.
- **Storages** (`storages`): cards with the storage icon, size and file count.
- **Activity** (`tasks`): task rings by status from `GET /api/tasks/counts` (`taskRings`: without "done", cancelled
  ones are not counted as errors and not included in the total) and a ring with a percentage for each running
  upload/archive.
- **Upload map** (`activity_map`): a grid of days over a year from `GET /api/files/activity` (`useFileActivity`,
  `activityGrid`; without the endpoint, an empty grid and "no data").
- **System** (`system`): the `HealthRack` rack (`components/health.tsx`, rows `healthRows` by `HEALTH_GROUPS`;
  `GET /api/health`, `useHealth`, polled every 15 s). Telegram, Workers and Infrastructure groups with a lamp for the
  worst status, and "healthy / failing · N of M" on top. A row is a lamp, the name, "what it does", and a metric from
  `details` (`latency_ms` → "3 ms", <1 → "<1 ms"; `last_seen_s` → "2 s ago"; local Telegram checks and no data → "ok").
  A failure is a blinking red lamp (no blinking without animations) and "✗ no signal 40 s" / "✗ failing". In a narrow
  container the metric goes under the name (container queries). The same rack is on `/telegram`.
- **Telegram** (`telegram`): admin/root only, the account-wide Telegram guard (`GET /api/telegram/guard`, polled every
  5 s, `lib/guard.ts`, `components/guard.tsx`). No per-class rings: the load rows below carry the same numbers.
  Breaker row: red LED + "tripped: reason" + since/until or "normal"; root gets "Resume" (`Confirm`, `POST /api/telegram/guard/resume`; Telegram's own pauses stay). Last 10
  FloodWaits: time, wait, class, kind when not a plain FloodWait (`guard.kind.*`: non-Premium speed limit, slow mode,
  other wait; spam restriction / frozen in red), background/request.
  Load section («Нагрузка», `GuardLoadView`, from `stats` of the same response, no extra request): a 1 / 30 / 60 min
  switch (`aria-pressed` buttons, default 1 min); per class a row (`loadRows`) with a bar and "used of limit" colored by
  load (`loadTone`: green < 60 %, amber < 90 %, red ≥ 90 %), a note and a 60-minute sparkline (`sparkPoints`, inline
  SVG). The note is a red "paused 1 min 30 s" countdown while `paused_until` is ahead, amber "slow …" during
  `slow_until`, else "N left" ("not limited" for `read` without a limit). Every cell has a fixed width and never wraps
  (`whitespace-nowrap`, "used of limit" is `16ch` wide, enough for 360000 of 360000), so switching windows never moves
  the rows. Paced classes use the window's `used`/`limit`/`remaining` (limit = effective rate × minutes); `read` without a
  limit shows the count only; channels show the 24 h budget (`actions.create.used/limit`) and downloads the active slots
  (`actions.download.active/limit`). Below: «Откуда запросы» — calls per origin in the window (API, public links,
  network drives, torrents, uploads, archives, previews, trash purge, other) with a per-class split, and the FloodWait
  count of the window with a split by kind (`flood_waits.kinds`).
- **Users** (`users`): admin/root only, `GET /api/users`.

Above the blocks, admin/root see a red banner (`GuardBanner`, `role="alert"`, `guardAlert`) while the breaker is open
(reason, until) or any class is paused (classes, longest countdown). When Telegram restricted the account
(`restricted.kind` = `peer_flood` / `frozen`) the banner leads with a critical line (larger text) with the advice: stop
uploads and deletes, do not retry, @SpamBot and appeal, lower the limits, then «Возобновить», plus a «Что делать» link to
the backend `docs/account-safety.md`, and the next automatic probe time with the attempt number (`restricted.probe_at`,
`probes`); the plain breaker line is not repeated then. Root sets the probe interval and its cap in «Защита Telegram»
(`restricted_probe_seconds`, `restricted_max_probe_seconds`). It is shown even when the Telegram block is
hidden; guard alerts appear nowhere else in the UI.

A hidden block is not rendered, and its query is not sent.

**Block order and visibility.** "Customize" turns on edit mode: above each block, in a dashed frame, there is a drag
handle (pointer events, mouse and finger), the name, a "Show" toggle (a hidden block shows dimmed and struck through)
and "up/down" buttons with `aria-label` (visible on hover/focus, always on touch; the new position is announced via
`aria-live`). "Cancel" or Esc drop the draft, "Default" restores the default order with everything visible, "Done"
saves `interface.dashboard_layout` and `interface.dashboard_hidden` (a separate `PATCH`, only if they changed). While
the draft is unsaved, leaving through an app link asks for confirmation (`useBlocker` + `Confirm`), and closing the tab
triggers `beforeunload`. Block ids are `DASHBOARD_BLOCKS`; the checklist does not move. Rendering (`blockOrder`): known
ids in the saved order, then missing ones in the default order, unknown ones skipped; reordering is `moveBlock`,
visible ones are `visibleBlocks`. The old `interface.activity_map = false`, while the server does not return
`dashboard_hidden`, reads as a hidden map (`hiddenBlocks`).

## Storages

`/files` without `?path` (`components/storages.tsx`): totals (files, size, storages), the channel limit ring with a
reminder (to get more storages, delete unneeded channels/groups in Telegram or unneeded storages) and cards with size
and file count (`total_size`, `files`; `null` shows "no data"). There are no "fill" bars: a Telegram channel has no
size limit.

Every approved account except root has one personal storage (`storage.personal`, badge «personal» on the card), named
after its login in uppercase and created by the backend together with the account. «Create» and the «need more storages»
reminder show only to admin/root. Edit, photo, «Clear» and «Sharing» show on a card when `isAdmin(me)` or
`storage.owner_id === me.id` (`manages` in `StorageList`); «Delete» only to admin/root and never on a personal storage.
For a personal storage the name field is disabled with a hint and `PATCH` carries only `description`: the backend answers
`409 personal_storage` to any `name`.

«Clear storage» (`ClearStorage`, eraser icon) always asks first, with the same trash note as folder deletes
(`useDeleteNote`, see Trash), then `POST /storages/{id}/clear` → `{path, deleted_files, trash_id}`: «Moved to the trash»
with «Undo», «Deleted for good» when `trash_id` is `null` but files were deleted, otherwise «The storage is empty».

The backend still answers `403`
for anything else. The storage form (`StorageForm`) takes its fields from the storage on every open (`name: null` → empty),
and "Cancel" resets the draft. The description is sent as is, and an empty string clears it (the backend reads `null`
as "do not change"). The photo must be `image/jpeg|png|webp|heic|heif|gif` up to 10 MB (the backend's `PHOTO_MAX`,
checked before sending). The picker (`PhotoPicker`) hides the native input behind a «Choose photo» label-button and
shows a small preview (object URL, revoked on change and unmount), the file name and «Remove». `PUT /storages/{id}/photo` is a separate mutation after a successful `POST`/`PATCH`: the form
closes and the list refreshes at once, and a photo error gets its own toast "Storage saved, but the photo failed to
upload", so sending again does not create a second channel.

«Share» (`ShareStorage`, share icon) opens the share dialog for the whole storage, «Access» (`StorageAccess`, shield
icon, plus the access marks) the access panel of the storage (see below). «Network drive» (`StorageDrive`, network
icon) is on every card for everyone who sees the storage and opens the drive info of that storage (see Network drives).

## Network drives

`/drives` (`pages/drives.tsx`, lazy, sidebar item «Сетевые диски» for everyone, also in Ctrl+K) lists every storage the
user can see as a WebDAV drive (`GET /api/webdav/drives`, backend `docs/flows/webdav.md`). Each drive (`DriveInfo` in
`components/drives.tsx`, also used by `StorageDrive`'s dialog on storage cards) shows:

- the full address `${location.origin}` + `url` (`driveUrl`, the backend gives the percent-encoded path
  `/dav/<name>/`) and the login, each with «Copy»;
- the password, hidden by default; «Show»/«Copy» fetch it on demand (`GET /api/webdav/drives/{id}/password`, which
  creates it on first use, hence the "created on first show" hint while `has_password` is false). It lives only in the
  component state (never in the query cache, a mutation cache or localStorage) and is gone when the card or dialog
  unmounts;
- «Change password» behind a `Confirm` warning that the old password stops working on all devices at once →
  `POST …/password`, the new one replaces the one in state.

Errors go through `showError` (`503 encryption_unavailable` when the server has no encryption key, `403` for a storage
no longer visible, `429` the shared toast, `404 webdav_disabled` once root turned drives off).

Root's switch `webdav.enabled` (`GET /api/account` → `webdav_enabled: false`) hides the sidebar item, the Ctrl+K entry
and the «Network drive» button on storage cards for everyone; `/drives` itself then shows only the title and «Network
drives are turned off by the administrator» and never asks for the drive list (the query waits for `['account']`). Below the list «How to connect» (`DriveHowTo`): macOS Finder (Cmd+K, full
URL), Windows (rclone/WinSCP/Cyberduck recommended; the built-in client needs HTTPS and refuses files over ~50 MB by
default), Linux (davfs2, rclone) and tips (work on documents locally and copy finished files; deletions go to the trash
if it is enabled; always the full drive URL, not the site root). The storage-card dialog links to this page instead.

## Sharing

`ShareDialog` (`components/share-dialog.tsx`) opens from the storage card, the «Share» button of the folder toolbar
(current folder or storage root) and «Share…» in a file's menu; all three show only when `isAdmin(me)` or
`storage.owner_id === me.id`, the backend still answers `403`. Logic in `lib/shares.ts`; backend contract in
`tcloud-backend/docs/flows/shares.md`.

Creating and editing public links needs `can_share` (`canShare(me)`: admins and root always, users only with
`can_share` from `/users/me`); without it the dialog hides «New link» and the edit pencil, shows a hint, and still
lets the user revoke existing links and manage people (`403 share_not_allowed` is mapped in case the flag changes
meanwhile). Passwords of new or changed links take 8–256 characters (`minLength`/`maxLength` on the field).

- **Public links**: `GET /api/storages/{id}/shares?path=` (exactly this folder, the storage path = storage links) or
  `?file_id=`. Each row: label, mode, expiry, password yes/no, uploaded/limit, per-file cap,
  creator; edit (inline form → `PATCH /api/shares/{id}`: label, new password or «Remove password», expiry, the limits of
  the link's mode; empty field = `null` = no limit) and revoke (confirm → `DELETE`).
- **New link**: mode View / Upload / View and upload (`MODES`; a file link is view only), label, password, expiry
  (`datetime-local`, sent as UTC ISO), max file size and total upload limit in MB (upload
  modes). `POST /api/shares` returns the token once: the dialog shows `${location.origin}/s/<token>` in a read-only
  field with «Copy» and a note that it will not be shown again. The token lives only in that component's state and is
  dropped when the dialog closes; it is never cached or stored.
- **People** (folders and storages, not files): the storage's accepted grants filtered to this folder and below, each
  with preset buttons (`PRESETS`: View = read, Upload = upload, Edit = read + upload + delete, all recursive; a grant
  with other flags has none pressed) → `PATCH /api/storages/{id}/grants/{grant_id}`, and revoke. The form takes a login,
  an optional subfolder and a preset and **invites** → `PUT /api/storages/{id}/grants` answers `202 {status: "invited"}`
  the same way whether the login exists or not, so the dialog always says «Invitation sent» and never hints at the
  login; a repeated invite refreshes it. Open invitations (`GET /api/storages/{id}/invitations`, query
  `storage-invitations/<storage id>`, filtered to this folder and below) show as «invited» rows with withdraw
  (`DELETE …/invitations/{id}`). `429 rate_limited` (20 invitations per hour) shows an inline note under the form next to
  the shared toast. Admins still grant directly on the user page (`PUT /api/users/{id}/grants`, raw `GrantFlags`).
- **Close access**: destructive confirm → `POST /api/shares/close` (`{path}`: every link and every user grant on this
  folder and below; `{file_id}`: the file's links) → toast with the counts.
- **My links** card on `/account`: `GET /api/shares` (links the user created on storages they still manage) with the same rows.

### Who has access

Only the storage owner, admins and root get `access` (`{people, links}`, each `self` | `inside` | `null`) on
`GET /api/folders` items and `GET /api/storages` items; for everyone else it is `null` and nothing renders.
`AccessMarks` (`components/access.tsx`) shows a people icon (grants) and a link icon (public links): bright
(`text-primary`) = the item itself is shared (`self`), dim = something inside it is (`inside`). Folders get both,
files only links (`people` is always `null`), storage cards both. Clicking the marks opens the access panel: for a
folder or storage card that folder/storage, for a file the current folder.

`AccessDialog` («Access», shield button in the folder toolbar next to «Share» and on storage cards) →
`GET /api/storages/{id}/access?path=` (query `['access', storageId, path]`, only while open): a flat list, one row per
user grant, active link or open invitation (`kind: "invitation"`, «<login> — invited», mail icon, revoke =
`DELETE /api/storages/{id}/invitations/{id}`): who (login / link label), rights (preset or flags, link mode; «folder files only» for a
non-recursive grant), the target type and its relation to the opened folder: «this folder» / «this storage» (`self`),
«nested: <path>» (`inside`), «inherited from <path>» (`above`; the storage name for the root). Clicking the relation
navigates to that folder (a file entry → its folder). Revoke (confirm): users → `DELETE /api/storages/{id}/grants/{id}`,
links → `DELETE /api/shares/{id}`. Every grant/link change (here, in `ShareDialog`, «Close access») invalidates
`folder`, `storages` and `access` (`ACCESS_CHANGED` in `lib/access.ts`) so the marks update.

Default deny (backend): a file id the caller cannot read answers `404 file_not_found` (shown as «File not found»), not
`403`; tasks whose file the caller can no longer see come with `file: null`.

### Public page `/s/:token`

`pages/share.tsx`, lazy, outside `Layout`: no `/users/me`, no sidebar, no login redirect (`leaveOn401` skips `/s/…`),
and every call uses `request(..., {retry: false})` so a visitor's own session is never refreshed or touched.

- `GET /api/public/shares/{token}` → `401 share_password_required` shows a password form (`POST …/unlock`; the
  `share_unlock` cookie is HttpOnly and handled by the browser, the password goes only in the JSON body); any `404`
  shows one "link not found or expired" panel. The answer is read once per visit (`staleTime: Infinity`, only an unlock
  invalidates it), so a lost connection does not remove the page or its running uploads; a link revoked meanwhile shows
  its error in the listing and under each file. Wrong passwords back off on the server: `429 rate_limited` with
  `retry_after` shows the error with a countdown and disables «Open» until it ends (`useCountdown`).
- Downloads of one link are capped (`429 rate_limited`, `retry_after` 5): «Download» first probes the
  URL with `Range: bytes=0-0` (`publicDownload`) and on an error shows a toast instead of a broken browser download, then
  starts the real download through a hidden `<a download>`. Thumbnails are not capped per link and behave like in the
  app: `Thumb` with `publicThumbUrl`, a failed one (`404` for files without a preview) shows the kind icon, no retry.
- File link: thumbnail, size, «Preview» (media) and «Download».
- View: paged listing (`/items`, 50 per page, `LoadMore`), relative `?path=` in the page URL, breadcrumbs starting at
  the link root, thumbnails (`/files/{id}/thumb`), preview dialog and download (`/files/{id}/download`).
- «Download folder» on View links (`FolderArchive`): `POST …/archives` `{folders: [path], format: "zip"}` for the
  current folder (`""` = the whole link folder at its root, subfolders included) → the state is polled with
  `GET …/archives/{id}` every 1.5 s (`ARCHIVE_POLL_MS`, `retry: false`, query `['public-archive', token, id]`) and shown
  inline: queue position, stage + percent and a progress bar; on `done` the archive is downloaded once through the same
  probe as files (`probeDownload` on `…/archives/{id}/download`) and a «Archive ready: <name>» link stays as a fallback.
  The archive id lives only in component state (a reload forgets it; the backend allows one unfinished archive per
  link, so a second visitor gets `409 archive_in_progress` → «already being built, wait»). `429` on start counts down
  on the button, on a poll it waits `retry_after` and polls again (no shared toast for `…/archives*`); `507`
  (`insufficient_storage`, `temp_quota_exceeded` = the creator's quota) → «no room right now»; the rest through
  `archiveError` (`too_many_items`, `too_large`, `*_not_found`) or `error.<code>` (`share_forbidden`,
  `archive_expired`, `archive_not_ready`); a `failed` task shows its `error`, `cancelled` (link revoked or expired) a
  line of its own.
- Selection (View links on folders/storages): a checkbox per row (`d:<relative path>` / `f:<file id>` keys, Shift-click
  ranges via `selectRange`) and «Select all» over the loaded items with «Selected N of M». «Download selected» sends
  the same `POST …/archives` with `{folders, files, format: "zip"}` (split by `selectionPayload`, `priority` dropped) and
  uses the same progress/download flow, clearing the selection once the archive is accepted; exactly one selected file
  downloads directly (`publicDownload`), no archive. The selection is stored with its `path`, so opening another
  folder drops it.
- Upload (View and upload: into the current folder; Upload: drop zone and nothing else, with an antivirus note):
  drop zone + file picker, one raw `POST …/uploads?name=&path=` at a time over XHR (`publicUpload`, progress, no
  refresh on 401). Before sending, `uploadProblem` checks each file against `max_file_size` and `upload_bytes_left`
  minus the bytes already accepted on this page; a `429` rate limit is waited out and the same file
  sent again (`retryLimited`, waits up to `RATE_WAIT_MAX`); server errors (`413 too_large` / `share_quota_exceeded`, a longer
  `429`, `daily_upload_limit` of the link creator) show under the file. The Telegram send quota never rejects: over it the file is
  accepted and sent later by the server.
- Names are rendered only as React text.

## Trash

`/trash` (`pages/trash.tsx`, lazy, logic in `src/lib/trash.ts`, backend `docs/flows/trash.md`). A storage filter
(«All storages» or one), then `GET /api/trash?storage_id=&limit=50&offset=` pages, newest first, loaded on scroll with
the same `LoadMore` sentinel as the folder listing (`useInfiniteQuery`, next `offset` = `nextOffset` while `has_more`).
Columns: name with a file/folder icon, from where (`trashWhere`: storage name › parent folders, never ids), who deleted
(`—` for a deleted user), when, «in N days» (`daysLeft(purge_at)`, the exact date as a title), size (and file count for
folders). Lost entries: a file entry with `lost` gets a red LED chip «deleted in Telegram» and a disabled «Restore»; a
folder with `lost_files > 0` gets an amber chip «partial: N files lost» and restores what is left. While `purging > 0`
an amber chip «deleting: N» shows next to the total and the list refetches every `TRASH_PURGING_POLL_MS` 5 s.

- «Restore» → `POST /api/trash/{id}/restore` (`restoreOrClash`). `409 conflict` opens a dialog in the upload
  `ConflictDialog` style: Cancel / Keep both / Replace (retried with `on_conflict=keep_both|replace`); a file entry
  shows the `suggested_name`, a folder entry the number of clashing files (`conflicts`). The toast says how many files
  came back and how many were lost. `410 trash_item_lost` and `404 trash_entry_not_found` are error toasts.
- «Delete forever» (`DELETE /api/trash/{id}`, confirm) and «Empty trash» for the filtered storage / «Empty all» without
  a filter (`DELETE /api/trash?storage_id=` / `DELETE /api/trash`, confirm) show only to the storage owner and
  admin/root (`ownsStorage`, `canEmptyAll`); the backend still answers `403` otherwise. The toast says how many files
  were queued; the entries vanish at once and the purge runs slowly in the background.

A cleared storage is one `folder` entry with the path `tcloud/<id>`: `trashName` shows it as «Contents: <storage name>» and
`trashWhere` as the storage name (`storage_name`, then the entry's `name`, then the generic «storage», since both may be
empty); it is restored like any folder.

Deleting in the folder view and clearing a storage (`hooks/use-trash.ts`): the confirm text (`useDeleteNote`) comes from `trashPolicy`. For a storage the user owns (or an ownerless
one for root) their own `trash` setting is known: «goes to the trash for N days» or «the trash is off: deleted for
good»; for other storages the owner's setting is unknown, so the text says it goes to the trash if the owner has it on.
Both deletes answer `trash_id` (`DELETE /api/files/{id}` → `{trash_id}`, `DELETE /api/folders` →
`{path, deleted_files, trash_id}`; `null` = the trash was off). One item: «Moved to the trash» with «Undo», or «Deleted
for good». A selection collects the non-null ids of its deletes: «N items moved to the trash» with «Undo», or «N items
deleted for good» when every id is `null`. The deletes go one by one (`bulkDelete`): the first `429` stops the loop, any
other error skips only its item. Exactly the items that were not deleted stay selected, and one error toast replaces the
success and rate-limit ones: how many were deleted (with «Undo»), how many are left and why, with the wait for a `429`
(`trash.notDeleted`). «Undo» restores the ids one by one (`restoreMany`, no `on_conflict`) and
sums them up in one toast (`undoText`): restored and lost files; any entry that failed (a `409` conflict or another
error) makes it an error toast «N not restored, finish in the trash» with an «Open trash» action.

## Invitations

`/invitations` (`pages/invitations.tsx`, lazy; sidebar item only for `user` accounts, since only active users can be
invited, with the open count as a badge: query `invitations`, polled every `INVITATIONS_POLL_MS` 60 s):
`GET /api/invitations` → one row per invitation: folder («Whole storage» for the root), rights, inviter, expiry,
«Accept» (`POST /api/invitations/{id}/accept` → the grant; invalidates `invitations`, `storages`, `me`) and «Decline»
(`DELETE /api/invitations/{id}`). The storage name is unknown until the invitation is accepted.

## Users

`/users` (admin/root): «Requests» at the top lists self-registered accounts waiting for approval (`pending` in
`GET /api/users`, filtered on the client): login, request date, «Approve» (`POST /api/users/{id}/approve`) and
«Reject» (confirmation, `DELETE /api/users/{id}`, frees the login); both invalidate `users` and `user`. Approving and
creating an account also create its personal storage, a Telegram channel, so they may take a while (the button says so and
is disabled) and may fail with a Telegram error; then nothing changes and the admin can retry. On success `storages` and
`account` refresh too. Deleting an approved account on `/users/:id` warns that the personal storage, its files and its
channel are deleted for good and other storages stay (a pending account has no storage, so its text does not say that);
`409 storage_busy` advises to wait or to block the user first, which cancels their uploads. Each request row
has «Can create public links» (sent as `{can_share}` in the approve body, off by default); on `/users/:id` the same
switch (`PATCH /api/users/{id}` `{can_share}`) shows for `user` accounts (admins and root may always share). Pending users
carry a «pending» badge in the table and on `/users/:id`.

## Read and write lamps

`StorageIcon`, `useStorageIo`, `storageIo`/`lingerIo` in `src/lib/dashboard.ts`. Each storage icon has two pixel arrow
lamps.

```mermaid
flowchart LR
    send["tab sends<br/>useSending"] --> w["write (↓ amber)"]
    up["upload tasks queued/running<br/>with a path in tcloud/&lt;id&gt;"] --> w
    arch["storage archive<br/>stage: archiving"] --> r["read (↑ violet/white)"]
    dl["download / preview<br/>markRead → GET /storages/activity after 300 ms"] --> srv
    srv["GET /api/storages/activity<br/>anyone, + 1 s tail"] --> merge["serverIo + mergeIo"]
    w --> merge
    r --> merge
    merge --> lamp["StorageIcon, IoTag"]
```

- For downloads and previews (`<a download>`, `<img>`, `<video>`) the browser reports no end, so their lamp is
  server-only: `markRead` (`src/lib/reads.ts`) asks for a fresh `GET /api/storages/activity` after `READ_POKE_MS`
  (300 ms).
- A local lamp goes off the moment the operation ends: a send on XHR load/error/abort (a cancelled one at once, even
  though the "Cancelled" card stays for 3 s), a task when polling returns `done/failed/cancelled`. A short operation
  stays lit at least `IO_MIN_MS` (500 ms) from its start (`lingerIo`), a long one goes off at once.
- After a local operation ends, the server's `true` of the same kind for that storage is ignored until an answer
  received later than the end + 1 s (`endIo`, `freshServerIo`): otherwise the server's tail and a stale answer would
  keep the lamp on.
- `['storage-activity']` is polled every `IO_FAST_POLL_MS` (500 ms) while any lamp is lit, otherwise every
  `IO_IDLE_POLL_MS` (3 s), only while the tab is visible.
- An unavailable channel has both lamps red. During a write, a running strip "uploading N · P%" shows under the icon
  (`useStorageActivity`), afterwards "written"; next to it a "write"/"read" tag (`IoTag`). This sidebar strip is the only
  aggregate upload progress; there is no "writing: <file> · 42%" line above the folder listing (it jumped between files).

## Extras behind flags

`src/lib/features.ts`, the `interface.fx_*` flags, the "Extras" group in settings; off by default except easter eggs
and tips (`fx_easter_eggs: true`). 8-bit sounds via WebAudio without files (`src/lib/sounds.ts`: click, done, error;
`TaskWatcher` sends the completion events as `tcloud:task-finished`) and easter eggs (the Konami code unlocks a secret
amber theme, `src/lib/eggs.ts`; pixel art in an empty folder and on the 404 page, a random tip at the bottom of the
page) live in `components/extras.tsx`. The pet, pixel cursor, confetti and achievements are gone: their
`fx_pet`/`fx_cursor`/`fx_confetti` flags are ignored, and `tcloud.achievements` is removed with the other old keys
(`migrateLegacy`).
