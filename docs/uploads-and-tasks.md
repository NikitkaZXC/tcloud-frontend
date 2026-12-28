# Uploads and tasks

The API has no "my tasks" list (only by id or `batch_id`), so the browser remembers the ids of the tasks it started and
polls them in batches: `taskLoader` (`lib/tasks.ts`) collects the ids requested by the `['task', id]` caches within one
tick into one `GET /api/tasks?ids=…` (`TASKS_PER_REQUEST` = 100 per request); ids missing from the answer count as gone
(like a 404). After a flush of N requests the next one waits at least N × `REQUEST_GAP_MS` (200 ms) and collects the ids
asked for meanwhile, so one tab sends at most about 300 poll requests a minute (the backend's `API_USER` limit is 1200)
however many tasks are tracked; with thousands of them each task is just polled less often. An upload from the device has two stages: sending the body from the tab (XHR) and a task
on the server.

## Entry points

All files from the device reach `UploadDialog` (`components/upload-dialog.tsx`) through the `files` state in
`FolderView` (`components/folder-view.tsx`). URLs go to `UrlUploadDialog`, torrents to `TorrentDialog`.

```mermaid
flowchart LR
    pick["input file"] -- fromFiles --> setFiles
    dir["input webkitdirectory"] -- "fromFiles → choose" --> setFiles
    paste["Ctrl+V (paste)"] -- fromFiles --> setFiles
    dropF["drop without entries"] -- fromFiles --> setFiles
    dropD["drop folders<br/>webkitGetAsEntry"] -- "readEntries (lib/dir-upload.ts) → choose" --> setFiles
    palette["Ctrl+K: tcloud:folder-action<br/>upload / upload-folder"] --> pick
    palette --> dir
    setFiles["FolderView: setFiles(Picked[])"] --> dialog["UploadDialog"]
    paletteUrl["Ctrl+K: url"] --> urlDialog["UrlUploadDialog"]
    btnUrl["'By URL' button"] --> urlDialog
    dialog --> xhr["POST /api/uploads (XHR)<br/>one file at a time;<br/>> 64 MiB as a chunked session"]
    urlDialog --> batch["POST /api/uploads/batch"]
    btnTorrent["'Torrent' button"] --> torrentDialog["TorrentDialog"]
    torrentDialog --> addTorrent["POST /api/uploads/torrents {magnet}<br/>or /uploads/torrents/file (body)"]
    addTorrent --> track
    archive["'Download folder' menu<br/>POST /api/folders/archive"] --> track
    sel["'Download as archive' for the selection<br/>POST /api/folders/archive/selection"] --> track
    retry["Tasks: 'Retry'<br/>POST /api/tasks/{id}/retry"] --> track
    xhr --> track["trackTask(id)<br/>lib/tasks.ts"]
    batch --> track
```

- `choose` with an empty list does not open the dialog but shows "no files"; empty folders are not uploaded.
- `Picked.path` is the relative path (`webkitRelativePath` or the path from the traversal); the final path is
  `joinPath(folder, path)`, and the backend creates missing folders.
- Options: `uploadOptions(settings.uploads)` as the starting values; changes in the dialog apply to this upload only;
  `withSendAs` turns `encrypt` off for `media` and on for `file`. Every option is sent explicitly in the query string.
- Upload dialog: the file list (name with an ellipsis, size on the right) scrolls inside itself and the dialog is never
  taller than the screen; the "Send as", "If the file exists" and "Priority" fields show a hint for the chosen option
  under the field; "Encrypt" is disabled (not hidden) unless sending as a file; "Skip antivirus scan" sends
  `skip_scan` (never preset from settings, also in URL batch items and upload sessions), hidden when
  `GET /api/account` → `antivirus_enabled` is false, and disables "Accept unscannable" while checked; at the bottom, "N files · size" on the
  left and "Upload" on the right.

## Sending files

```mermaid
sequenceDiagram
    autonumber
    participant D as UploadDialog.start()
    participant U as lib/upload.ts
    participant B as Backend
    participant T as lib/tasks.ts
    D->>U: startSending(path, size) for each file
    D->>D: onClose(), toast "queued: N"
    loop files one by one
        D->>U: uploadFile(file, {...options, path}, onProgress, sendingSignal(id))
        alt already cancelled (cancelSending before start)
            U-->>D: AbortError, no request
        end
        U->>B: XHR POST /api/uploads?path=…&send_as=…&encrypt=… (body = file)
        B-->>U: upload.onprogress
        U->>U: updateSending(id, loaded)<br/>at most every SENDING_TICK_MS (250 ms), the last byte always,<br/>rate = nextRate (smoothing 0.7/0.3)
        alt 401
            U->>B: POST /api/auth/refresh
            U->>B: repeat the XHR
        end
        alt 2xx
            B-->>U: Task
            U-->>D: task
            D->>T: hintTask(id, {encrypt}),<br/>setQueryData(['task', id], task), trackTask(task.id)<br/>(the widget sees the task at once, a new request right on mount)
        else 409 conflict (no "Apply to all" in this batch)
            U->>U: askConflict: item "file exists, waiting for a decision", question queued in ConflictDialog
            alt "Replace" / "Keep both"
                U->>B: the same request with on_conflict=replace / keep_both (once)
            else "Cancel" / the item's cross
                U-->>D: send nothing, remove the item
            end
        else "Cancel" (cancelSending → abort → xhr.abort())
            U-->>D: AbortError, no notification
        else 429 with a wait up to RATE_WAIT_MAX (120 s)
            U->>U: retryLimited: wait retry_after (a cancel ends it at once)
            U->>B: the same request again, until it is accepted
        else error
            U-->>D: throw ApiError
            D->>D: toast "name: error"
        end
        D->>U: finishSending(id)<br/>a cancelled one stays as "Cancelled" for CANCELLED_HOLD_MS (3 s)
    end
```

- Sending progress lives only in the tab's memory (`useSending`); each item has its own `AbortController`
  (`startSending`/`sendingSignal`/`cancelSending` in `lib/upload.ts`). While the list is not empty, `TaskWatcher` adds a
  `beforeunload` handler so the browser asks before closing (cancelled items and paused chunked sessions do not count).
  An item leaves the list when the response to the last request arrives (`POST /api/uploads` or the last chunk `PUT`
  → `202` with the task). The backend answers right after it has written the body to disk, created the task in Redis
  and published it to the `uploads.prepare` queue; the scan and the Telegram send run later in Celery. Only then is
  the task id known and tracked (`trackTask`), so the warning ends with the response, not with the last byte. From
  that moment the task row in the uploads panel says "On the server — you can close the tab" (`uploads.onServer`,
  for queued/running tasks without a cancel request); after reopening the tab the tracked task keeps its progress
  and result.
- URLs: `parseUrlLines` (a line is `url` or `url | name`; split at the first " | " with spaces, so a `|` inside the URL
  and " | " in the name do not interfere; the default name is the last path segment, broken `%` sequences stay as is) →
  `POST /api/uploads/batch {items}`; for each item with a `task`, `setQueryData(['task', id], task)` and `trackTask`;
  with an `error`, a notification.
- Name conflict: `UploadDialog` sends `on_conflict` from the settings/dialog; only when it is `error` and the path is
  taken does the server answer `409 conflict` with `suggested_name` (the same for `POST /api/uploads` and for session
  creation). `sendTracked` with a `Batch` (one per "Upload") queues the question (`askConflict`, `useConflicts`);
  `ConflictDialog` (in `Layout`, `components/upload-dialog.tsx`) shows the first one: "Replace" (retry with `replace`;
  the frontend does not know the delete permission, so the button is always there and a `403` arrives as a regular
  error), "Keep both" (retry with `keep_both`, captioned "will most likely be named `suggested_name`"; without read
  access to the folder the backend sends no `suggested_name`, so there is no caption, same buttons), "Cancel" (and Esc)
  sends nothing and the item disappears at once. The "Apply to all" checkbox (when the batch has more than one file)
  answers all waiting questions of this batch at once and is remembered in `Batch.choice` for the next ones. While a
  question is open, the other files of the batch wait (sending is sequential), and the item shows in the uploads panel as
  "file exists, waiting for a decision"; its cross or "Cancel all" removes the question. A retry asks at most once;
  `409 upload_in_progress` is still a notification. Resuming a session (`resumeUpload`) does not ask: the conflict was
  checked when it was created.
- A finished task with `skipped_exists` can arrive with `file: null` (an upload-only grant): the frontend does not read
  `task.file` and takes the title and folders from `task.path` (`taskTitle`, `taskFolders`).
- After the answer (plain or session), `sendTracked` calls `hintTask`, `setQueryData`, `trackTask`, and shows an error
  as a "name: error" notification (a cancel stays silent). `413 too_large` and `chunk_too_large` show `limit` as a size
  (`errorParams` in `lib/api.ts`).

- Rate limits: a big folder goes over the backend's 300 upload requests per minute, so `retryLimited` repeats
  `POST /api/uploads` and the session creation after `retry_after` for as long as the server asks (`rate_limited`,
  `too_many_tasks`); the row stays, the shared toast shows the wait. Quota codes (`daily_upload_limit` and the others in
  `QUOTA_CODES`) and waits over `RATE_WAIT_MAX` give up with a "name: error" notification, which replaces the shared one.
  Chunk `PUT`s keep their own retries (below); when those run out on a `429` the notification names the file too.

### Large files in chunks

`uploadFile` sends a file larger than `CHUNK_SIZE` (64 MiB, like the backend's `UPLOAD_CHUNK_SIZE`) through a session
(backend `docs/flows/uploads.md`, "From the device in chunks"); smaller ones go as before in one `POST /api/uploads`.

```mermaid
sequenceDiagram
    participant D as UploadDialog / uploads panel
    participant U as lib/upload.ts
    participant L as localStorage
    participant B as Backend
    D->>U: uploadFile (size > CHUNK_SIZE)
    U->>B: POST /api/uploads/sessions?size=N&path=…&options
    alt 200 Task (on_conflict=skip)
        B-->>U: task done, no session
    else 409 conflict
        B-->>U: ConflictDialog question, like POST /api/uploads, retry with replace / keep_both
    else 429 with a wait up to RATE_WAIT_MAX
        B-->>U: retryLimited: wait retry_after, repeat the POST
    else 413 too_large / quota or long 429 / 507 / upload_in_progress
        B-->>U: error → toast, like POST /api/uploads
    else 201 UploadSession
        U->>L: tcloud.uploads.sessions += {session_id, user_id, path, size, name, lastModified, expires_at, encrypt}
        loop offset < size
            U->>B: PUT /sessions/{id}?offset=K (file.slice(K, K + chunk_size))
            alt 200 UploadSession
                B-->>U: new offset, expires_at → L
            else 409 offset_mismatch
                B-->>U: offset, continue from it
            else network / 5xx / 429 / upload_session_busy
                U->>U: pause chunkRetryDelay (1, 2, 4… s or retry_after), up to 5 times
            end
        end
        B-->>U: 202 Task → remove from L
    end
    Note over U,B: cancel: abort XHR → DELETE /sessions/{id} (retried on busy), remove from L<br/>cancel during POST /sessions: the POST is not aborted, once session_id arrives → DELETE at once<br/>403 forbidden on PUT (grant revoked, the server already deleted the session): remove from L without DELETE, error, no "paused"<br/>retries exhausted or 401 (refresh failed): the session stays in L as "paused"<br/>404: GET /tasks/{id} (the answer to the last chunk may have been lost), otherwise error and remove from L<br/>other API error: DELETE and remove from L
```

- Progress is the bytes accepted by the server plus `upload.onprogress` of the current chunk, through the same
  `updateSending`.
- Sessions live in `localStorage` `tcloud.uploads.sessions` (every access in try/catch; ones expired by `expires_at`
  or of another user, `user_id` from the session response, are dropped on read; see `claimLocalState` in
  `architecture.md`). Sessions that are not running in any tab (`usePausedSessions`), after a reload or exhausted
  retries, show in the sidebar uploads panel (the indicator turns red) as "paused, pick the file again" with a "Pick file" button and a
  cross (`discardSession`: `DELETE` and forget). The picked file is checked by name, size and `lastModified`
  (`sameFile`; a different one is an error and can be picked again), then `resumeUpload`: `GET` the session for its
  `offset` and the same loop.
- While a tab sends a session it holds the Web Lock `tcloud.upload.<session_id>` (`withSessionLock`). Other tabs leave
  such sessions out of the paused list (`syncPausedSessions`: `navigator.locks.query()` on start, on every write of the
  list and on its `storage` event), and wait for the lock in shared mode, so the list is refreshed as soon as the upload
  ends or its tab is closed. Resuming and discarding take the same lock with `ifAvailable`; if another tab holds it,
  nothing is sent and the user sees `upload_session_busy`. Without Web Locks (plain http) a tab knows only about its own
  uploads and shows the rest as paused.
- On app start, `TaskWatcher` shows a "N unfinished uploads" notification once, with a "Show" button that opens the
  uploads panel (`openUploads`).

## Task tracking

```mermaid
sequenceDiagram
    autonumber
    participant T as lib/tasks.ts (tcloud.tasks, tcloud.tasks.pending)
    participant Q as useTasks (hooks/use-tasks.ts)
    participant B as Backend
    participant W as TaskWatcher
    participant C as QueryClient
    T-->>Q: useTrackedTasks(): id[]
    loop queued every 5 s, running every 1 s (pollInterval), until done/failed/cancelled
        Q->>Q: queryFn ['task', id] → loadTask(id) (taskLoader):<br/>ids of one tick are collected (10 ms)
        Q->>B: GET /api/tasks?ids=a&ids=b… (up to 100 ids per request, more means several)
        B-->>Q: {items, summary}, visible tasks only
    end
    Q-->>W: results (an id missing from items → ApiError 404)
    alt 404 (the task is gone)
        W->>T: forgetTasks(gone)
    else finished status and the id is in pending (isPending)
        W->>T: reportTask(id, forget): remove from pending,<br/>done without an archive is forgotten entirely
        W->>W: collects the finished ones of this answer
        W->>W: dispatch tcloud:task-finished (detail = status)
        alt done + archive
            W->>W: toast "archive ready" + "Download" button<br/>markRead(path), location = /api/tasks/{id}/archive
        else done
            W->>W: toast "done"
        else failed
            W->>W: toast with errorText(task.error)
        end
    end
    opt something finished in this answer
        W->>C: invalidate task-counts; if there are non-archives, ['folder', the task's folder and its ancestors] (taskFolders),<br/>storages, account, activity, search, mimes, batched by refreshFolders:<br/>one refresh REFRESH_MS (1.5 s) after the first finish, covering all finished meanwhile<br/>a folder reload already running is not cancelled, one more follows it
    end
```

`TaskWatcher` is mounted in `Layout` once for the whole app. `trackTask` puts the id into both `tcloud.tasks` and
`tcloud.tasks.pending` (stored as `{id, user_id}`, only the signed-in user's are read) (tasks whose completion has not been reported yet); retrying a task puts it into pending again.
A finished task from pending triggers a notification exactly once, even if it was already finished at the first poll
or finished while the tab was closed; after `reportTask` a page reload does not repeat it. Done tasks without an
archive are forgotten right after the notification; `failed`/`cancelled` ones and finished archives (the "Download"
button on Tasks) stay until "Forget". `trackTask` keeps the newest `MAX_TASKS` (50) already reported tasks; pending ones
are never dropped, so every upload is reported however many wait. The uploads panel and Tasks render `SHOWN_TASKS` (50)
rows at first (`shownTasks`: when there are more, failed first and queued last) and "Show more" adds 50. Finished tasks never go stale in the cache (`staleTime: Infinity`)
and are not refetched on mount. Other tabs pick up both keys via the `storage` event. Invalidation happens at once,
one per batch answer (all tasks of one `GET /tasks?ids=` are handled in one effect pass, and running tasks are polled
every 1 s, so listings are not hit more than once a second); only the listings of each task's parent folder and its
ancestors are refreshed (folders show their size), and archives do not touch listings. A refresh reloads every loaded
page of a listing in turn, so it never cancels a reload that is already running (`cancelRefetch: false`): it waits for it
and then reloads once more, however many refreshes came meanwhile. Otherwise a deeply scrolled folder would start over
on every refresh and never update during a long upload.

### Lifecycle of an item in the browser

```mermaid
stateDiagram-v2
    [*] --> Sending: startSending
    Sending --> Tracked: uploadFile ok → trackTask
    Sending --> [*]: send error → toast
    Sending --> Conflict: 409 conflict
    Conflict --> Sending: "Replace" / "Keep both" (or Batch.choice)
    Conflict --> [*]: "Cancel" at once, the cross after 3 s
    Sending --> Aborted: "Cancel" → xhr.abort(), plus DELETE for a session
    Sending --> Paused: session, network retries exhausted or 401
    [*] --> Paused: reload with an unfinished session no other tab is sending
    Paused --> Sending: "Pick file" (the same file) → resumeUpload
    Paused --> [*]: cross → DELETE / expired / 404
    Aborted --> [*]: after 3 s
    [*] --> Tracked: batch / archive / retry → trackTask
    Tracked --> Polling
    Polling --> Polling: GET /tasks?ids=… every 5 s (queued) / 1 s
    Polling --> Finished: done / failed / cancelled
    Polling --> Polling: "Cancel" → POST /tasks/{id}/cancel (setQueryData + immediate refetch)
    Polling --> [*]: 404 → forgetTasks
    Finished --> Polling: "Retry" (setQueryData queued)
    Finished --> [*]: done without an archive, right after the notification (reportTask)
    Finished --> [*]: "Forget" / "Remove finished" (forgetTask)
    Finished --> [*]: reported and evicted by the MAX_TASKS cap (capTasks)
```

### Task statuses (as the frontend shows them)

`TASK_STATUS` and `TASK_STAGE` in `src/lib/tasks.ts`; `FINISHED` in `hooks/use-tasks.ts`.

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running
    queued --> cancelled: cancel
    running --> done
    running --> failed
    running --> cancelled: cancel
    failed --> queued: retry (URL tasks only)
    cancelled --> queued: retry (URL tasks only)
    done --> [*]
```

Steps are `task.step`, see "Steps and cancel" below. Stages are the `TASK_STAGE` labels (fallbacks while `step` is still
`null`) (`downloading`, `scanning`, `uploading_tg`, `archiving`, `done`); the stage order and retry rules are set by the
backend (`tcloud-backend/docs/flows/uploads.md`, `docs/background-tasks.md`). A retry returns the same task (same id)
to `queued`. The "Retry" button appears only with `task.retryable` (backend: `source = url` in `failed`/`cancelled`).
`task.progress` is a percent 0–100, used in the frontend only through `taskFraction` (0–1).

Waiting reasons and warnings are translated by backend codes (`waitingText`, `warningText` in `lib/tasks.ts`):
`task.waiting.code` → the `taskWaiting.<code>` key (for `queue`, `taskWaiting.queue.<params.queue>`), each
`task.warning_details[]` → `taskWarning.<code>` with `params` (`count` goes into the plural as `n`, a `limit` in bytes
is formatted by `formatBytes`, e.g. `too_big_to_scan`; `scan_skipped` uses `taskWarning.scan_skipped.<params.reason>`,
`requested` or `disabled`). An unknown code (and `other`) is shown as the backend's English
text (`reason` / `message`). The code table is in `tcloud-backend/docs/flows/uploads.md`.

Waits with an end time (`waiting.until`) for `flood_wait`, `send_quota`, `telegram_paused` and `telegram_restricted`
(«Аккаунт Telegram ограничен — повторим автоматически в HH:MM») get a full sentence from
`waitNotice` (`taskWaiting.until.<code>`, time by `formatUntil`: `HH:MM` today, short date otherwise): «Telegram попросил
подождать до 14:05», «Лимит отправки в Telegram: отправится после 14:05», «Защита Telegram на паузе до …». It goes first in
the task row meta of the uploads panel (before «На сервере — вкладку можно закрыть») and replaces the generic «ждёт: …» on
`/tasks`. Over the per-user send quota (15 files a minute, 1000 a day) uploads are never rejected: the server accepts the
file and sends it later in order, so `send_quota_exceeded` no longer exists (removed from `QUOTA_CODES` and the error keys).

### Torrents

Backend flow: `tcloud-backend/docs/flows/torrents.md`. Entry point: "Torrent…" in the "Upload" menu of the folder toolbar opens
`TorrentDialog` (`components/torrent-dialog.tsx`) for the current folder (any user who may upload there; a missing
right surfaces as `403` on start).

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant D as TorrentDialog
    participant A as API
    participant P as Uploads panel / TaskWatcher
    U->>D: magnet link, or pick/drop a .torrent file
    D->>A: POST /uploads/torrents {magnet} | POST /uploads/torrents/file (raw body)
    A-->>D: 202 Torrent {task, files | null}
    D->>D: setQueryData(['torrent', id], ['task', id]), rememberTarget(id, folder), trackTask(id)
    loop while files is null (magnet): every 1.5 s
        D->>A: GET /uploads/torrents/{id}
    end
    U->>D: tick files (all storable preselected), options, "Download"
    D->>A: POST /uploads/torrents/{id}/start {path: folder, files, upload options}
    A-->>D: 202 {task, items[{path, task, error}]}
    D->>U: toast per item error, "Torrent started: N files"
    P->>A: GET /tasks?ids=… (parent), GET /tasks?batch_id={id} (children, every 3 s)
    A-->>P: parent done = handed over
    P->>P: children finish → refresh folders; all done → forgetTask(parent)
```

- Choosing: `TorrentFiles` lists `files` with checkboxes; files with `skipped` (or `path: null`) are disabled with the
  reason (`torrent.skipped.<reason>`); "Select all"/"Select none" act on the shown (filtered) files; a search field
  appears above 50 files (`SEARCH_FROM`); at most 300 rows render (`MAX_ROWS`, "narrow the search"); the line above shows
  "N of M selected · size" (`selectedSize`). `files` is always sent explicitly (sorted indices). The options are the
  same `OptionsFields` as the other upload dialogs (admin-only flags hidden). The footer counts down
  `waiting.seconds` of `torrent_files` (`deadline` from the query's `dataUpdatedAt`, `Countdown`) and has "Cancel
  torrent" (`DELETE /uploads/torrents/{id}`).
- The dialog can be closed at any point: the parent task is tracked like any task. The target folder is kept in
  `localStorage` `tcloud.torrents.targets` (`rememberTarget`/`targetOf` in `lib/torrents.ts`, tagged `user_id`, last
  20, cleared by `forgetLocalUser`), so the panel can reopen the chooser for that folder.
- Uploads panel: the parent row (`TorrentRow`, `isTorrent` = `source: torrent` without `batch_id`) shows the torrent
  name, the step (`fetching_metadata`, `choosing_files` with the countdown and a "Choose files" button that reopens
  `TorrentDialog`, `downloading` with the bar, bytes, speed and peers/seeders from `task.torrent`); after start
  (`task.path` is the target folder) it loads the children with `GET /tasks?batch_id=` (`useBatch`, query
  `['batch', id]`, every 3 s until all are finished) and lists the unfinished ones (at most 50) as normal task rows under
  it, plus "Files: done of total". The parent's cancel = `POST /tasks/{id}/cancel` (same as `DELETE`), children cancel
  one by one.
- `TaskWatcher`: a torrent parent that ends `done` is reported once ("Torrent downloaded — sending the files") but not
  forgotten; a `TorrentBatch` per such parent polls the children, refreshes their folders as they finish and forgets the
  parent with a "Torrent uploaded" toast when every child is `done`. If a child failed, the parent stays in the panel
  with its children until "Forget". Children are never tracked themselves (a torrent can have thousands of files).
- `429 too_many_torrents` is a quota code (plain error with the `limit` count, no shared rate-limit toast). The
  `.torrent` body goes through the streaming nginx location (`/api/uploads/torrents/file`, no 1 MB cap).

### Steps and cancel in the upload widget

`task.step` (the backend step code, table in `tcloud-backend/docs/flows/uploads.md`, "Steps") is labelled by
`stepLabel` (`step.<code>` keys, an unknown code as is; `stepText` adds the percent to `scanning`, e.g. "Antivirus
scan 42%", from `step_progress` = ClamAV bytes; `eta` may be `null` there); `stepFraction` gives the bar from `step_progress` (`null` → a
striped indeterminate `Progress`); speed/remaining time are shown only for measured steps (`isMeasured`:
`downloading`, `analyzing`, `scanning`, `encrypting`, `sending`, `archiving`); `progress`/`speed`/`eta` refer to the
current step. The phase chain (`lib/steps.ts`):

```mermaid
flowchart LR
    upload["upload<br/>XHR in the browser"] --> check
    download["download<br/>queued_for_download, downloading,<br/>fetching_metadata, choosing_files"] --> check
    check["check<br/>queued_for_prepare, analyzing,<br/>scanning, converting"] --> encrypt["encrypt<br/>encrypting, previewing"]
    check --> send
    encrypt --> send["send<br/>queued_for_telegram, sending, finishing"]
    archive["build<br/>queued_for_archive, archiving"]
```

`taskPhases` takes only the phases that apply: an archive (`archive` or `source = archive`) has a single "build";
"upload"/"download" depend on `task.source` (`device`/`url`/`torrent`), "encrypt" on the `hintTask(id, {encrypt})` hint that the
dialogs keep in the tab's memory when the task is created. Without them (`source: null` on old tasks, no hint after a
reload) the phases are guessed from the current step: "download" shows only while downloading, "encrypt" only while
encrypting/previewing. `trail` fills the phases before the current one (`done`), the current one is `active`, for
`failed`/`cancelled` it is `stopped` (where the task stopped), and for `done` everything is filled.

Cancel: the cross on a file has no confirmation; "Cancel all" (when more than one is open) goes through `Confirm`.
Sending in the browser is cancelled by `cancelSending` (the XHR is aborted, there is no task); a task by
`POST /api/tasks/{id}/cancel`, with the answer put into the cache; the button is disabled while the request runs or
while `cancel_requested` (`canCancel`), labelled "Cancelling…", then "Cancelled" (`409 task_finished` silently).
`TaskWatcher` shows no "done" for `cancelled`. Cancelled tasks stay in the widget until the "Forget" cross, like
errors.

## Who reads tasks and sends

| Consumer | What it shows |
|---|---|
| `components/uploads.tsx` | sidebar indicator (`UploadsButton`, red with paused/failed) and panel (`UploadsDialog`): sends, paused sessions and non-archive `queued/running/failed/cancelled` tasks of every folder, torrent parents (also `done` ones while their children upload) with their children, with step, bar, phase chain, per-item cancel and "Cancel all" |
| `pages/tasks.tsx` | all tracked tasks, the step label (`stepLabel`, for failed/cancelled where it stopped), the `visibleTasks(tasks_filter)` filter (the toggle saves `interface.tasks_filter`), cancel/priority/retry/forget, the "Clear" menu (`DELETE /api/tasks?status=…[&all_users=true]`, see `ui.md`) |
| `pages/dashboard.tsx` | "Activity": rings by status from `GET /api/tasks/counts` (`useTaskCounts`, own tasks for 7 days, polled every 5 s; `taskRings`: with `tasks_filter = active_and_failed` without "done" and cancelled), progress of running tracked tasks, the first-run checklist (`lib/onboarding.ts`) |
| `hooks/use-storages.ts` `useStorageIo` | storage read/write lamps: sends (not cancelled) + upload tasks = write, `archiving` = read, plus `GET /api/storages/activity` (anyone, while an operation runs + 1 s; polled every 500 ms while a lamp is lit, otherwise 3 s, only in a visible tab, `serverIo`/`mergeIo`); `markRead` (download/preview) queries the server at once; after a local operation ends, the server's `true` is ignored until a fresh answer (`endIo`/`freshServerIo`); short ones stay lit ≥ `IO_MIN_MS` (`lingerIo`) |
| `components/extras.tsx` | reactions to `tcloud:task-finished` (behind the `fx_*` flags) |
