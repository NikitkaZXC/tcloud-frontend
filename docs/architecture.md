# Architecture

A single-page app on Vite + React 19. The frontend has no server of its own: in dev Vite serves the static files, in
Docker nginx does, and both proxy `/api` to the backend. All diagrams below are checked against the code; when a flow
changes, update its diagram in the same commit.

## App startup

Before the first render, `src/main.tsx` applies the interface settings (theme, `still`, language) from the
`lib/settings.ts` store and subscribes to its changes. Then the provider tree is mounted.

```mermaid
flowchart TD
    boot["main.tsx: applySettings()"] --> theme["applyTheme(ui.theme)<br/>lib/theme.ts"]
    boot --> still["html.still = !ui.animations"]
    boot --> lang["resolveLang + setLang<br/>html lang"]
    boot -. "subscribeSettings(applySettings)" .-> store[("settings store<br/>lib/settings.ts")]
    boot --> root["createRoot"]
    root --> strict["StrictMode"]
    strict --> qc["QueryClientProvider"]
    qc --> router["RouterProvider<br/>createBrowserRouter: one route * → App"]
    router --> app["App<br/>key = useLang()"]
    qc --> toaster["Toaster (sonner)<br/>theme = useTheme()"]
    app --> routes["AppRoutes"]
```

- `QueryClient` (`src/main.tsx`): retries only network errors and `5xx` (at most two); an `ApiError` with status
  `< 500` is not retried; `refetchOnWindowFocus: false`.
- The router is a data router (`createBrowserRouter`) with a single `*` route that renders the `<Routes>` of `App`: it
  is needed for `useBlocker` (the dashboard asks for confirmation before leaving with an unsaved block order). The route
  has an `errorElement` (`RouteError` from `components/extras.tsx`): a render error shows "Something went wrong" and a
  reload button instead of the default React Router page.
- `App` (`src/App.tsx`) mounts `AppRoutes` with `key={useLang()}`: changing the language recreates the whole route tree.
- There is no separate theme or i18n provider: both are module stores on `useSyncExternalStore` (`lib/theme.ts`,
  `lib/i18n.ts`, `lib/settings.ts`).

## Routes

`src/App.tsx`. Everything except `/login`, `/register` and the public share page `/s/:token` renders inside `Layout` (`src/components/layout.tsx`).

```mermaid
flowchart LR
    login["/login<br/>LoginPage"]
    register["/register<br/>RegisterPage (lazy, own Suspense)"]
    share["/s/:token<br/>SharePage (lazy, own Suspense, no auth)"]
    subgraph shell["Layout (needs /users/me)"]
        index["/ → Navigate startPath()"]
        dash["/dashboard<br/>DashboardPage (lazy)"]
        files["/files<br/>FilesPage"]
        search["/search<br/>SearchPage (lazy)"]
        tasks["/tasks<br/>TasksPage (lazy)"]
        invitations["/invitations<br/>InvitationsPage (lazy)"]
        account["/account<br/>AccountPage (lazy)"]
        settings["/settings<br/>SettingsPage (lazy)"]
        users["/users<br/>UsersPage (lazy)"]
        user["/users/:id<br/>UserPage (lazy)"]
        tg["/telegram<br/>TelegramPage (lazy)"]
        star["* → NotFound (fx_easter_eggs)<br/>otherwise Navigate startPath()"]
    end
    files --> list["no ?path: StorageList"]
    files --> folder["?path=tcloud/&lt;id&gt;/...: FolderView key=path"]
```

- `startPath` (`lib/settings.ts`): `interface.start_page` `dashboard|storages|tasks` → `/dashboard|/files|/tasks`.
- Routes are not guarded by role: the sidebar hides `/users` from non-admin/root users (`isAdmin`) and `/telegram` from
  non-root users; opening them directly gets a `403` from the backend.

### Bundle splitting

- `/login` and `/files` (the start pages) are in the main chunk; the other pages are `React.lazy` in `App.tsx`, each in
  its own chunk (`/telegram` pulls `qrcode.react` into its own chunk only; `/register` sits outside `Layout` with its own empty `Suspense`, and its proof-of-work worker `lib/pow.worker.ts` is a separate asset). `Suspense` around `<Outlet />` in `Layout`
  shows "Loading…" (`common.loading`) in the same style as other loading states, and the sidebar stays.
- `vite.config.ts` → `build.rolldownOptions.output.codeSplitting.groups`: `react` (react, react-dom, scheduler,
  react-router) and `vendor` (the rest of `node_modules` except `qrcode.react`). A new heavy dependency needed only by a
  lazy page must also be excluded from `vendor`, or it ends up in the initial load.
- Before: one `index.js` of 751 kB (gzip 227 kB). After: `react` 257 kB, `vendor` 244 kB, `index` 113 kB, shared page
  code 71 kB, pages 3–26 kB; no warning about a chunk > 500 kB.

## The `Layout` shell

```mermaid
flowchart TD
    me["useMe(): GET /api/users/me<br/>hydrateSettings(me.settings)"] --> s401{"401 error?"}
    s401 -- yes --> nav["Navigate /login<br/>state.from = path + search"]
    s401 -- no --> pend{"isPending?"}
    pend -- yes --> loading["'Loading'"]
    pend -- no --> err{"no me.data?"}
    err -- yes --> msg["error text"]
    err -- no --> ui["Sidebar + TaskWatcher + Extras<br/>CommandPalette + CornerHint<br/>SearchBar + main key=pathname → Outlet"]
    me -. "me.data ready" .-> mig["migrateLegacy() once"]
```

- A failed background refetch of `me` (network, `5xx`, `429`) leaves the app on screen while `me.data` exists; the error
  text replaces it only when there is no data yet. A `401` always leads to `/login`.
- `TaskWatcher`, `CommandPalette` and `SearchBar` are mounted outside `<main key={location.pathname}>`, so they survive
  page changes (the search bar keeps its focus).
- Sign-out (`logout(send)` + `useSignedOut` in `hooks/use-me.ts`; the sidebar sends `POST /auth/logout`, "Sign out
  everywhere" on `/account` sends `POST /auth/logout/all`, "End" on the current session on `/account` sends
  `DELETE /auth/sessions/{id}`): first `abortUploads()` (`lib/upload.ts`: aborts sending and waits until the chunked
  upload sessions are deleted on the server, with the `DELETE` still sent with the cookie, for at most `ABORT_WAIT_MS`
  3 s, `Promise.allSettled` + a timer), then the sign-out request (a `401` counts as already signed out) →
  `forgetLocalUser()` (clears `tcloud.tasks`, `tcloud.tasks.pending`, `tcloud.uploads.sessions`, the `hintTask` hints)
  → `queryClient.clear()` → `/login`. Convenience settings (`tcloud.mirror`, `tcloud.sidebar`, the `interface.*`
  copies) stay. A failed sign-out shows a toast through `useAction`, and the user stays on the page.
- Session end without sign-out (expiry, another account on the same browser): every entry in `tcloud.tasks`,
  `tcloud.tasks.pending` and `tcloud.uploads.sessions` carries `user_id`. `useMe` calls `claimLocalState(me.id)` on
  every `/users/me` (app start and after sign-in): entries of other users and untagged ones (old format) are dropped,
  the same user's paused uploads and tasks stay; switching to another user in the same tab also runs
  `forgetLocalUser()`. Before the first claim nothing is shown (`Layout` waits for `me`).

## Connection to the backend

```mermaid
flowchart LR
    browser["Browser<br/>fetch / XHR / links"] -- "/api/*, cookie access/refresh" --> proxy
    dav["WebDAV client<br/>Finder / Explorer / rclone"] -- "/dav/*, Basic auth" --> proxy
    subgraph proxy["one origin"]
        vite["dev: Vite proxy /api, /dav<br/>vite.config.ts<br/>API_URL or 127.0.0.1:8000"]
        nginx["Docker: nginx<br/>docker/nginx.conf.template<br/>API_UPSTREAM"]
    end
    proxy -- "Host preserved" --> backend["tcloud-backend<br/>FastAPI"]
```

- The frontend and the API are always on one origin, so the `access`/`refresh` cookies are sent without CORS
  (`credentials: same-origin`).
- The proxy must preserve `Host` (Vite does by default, nginx via `proxy_set_header Host $http_host`): the backend
  compares `Origin` with `Host`, otherwise state-changing requests get `403 cross_site_request`.
- nginx resolves the host of `API_UPSTREAM` at runtime through Docker DNS (`resolver 127.0.0.11 valid=10s`, `proxy_pass`
  with the variable `$api`), so a backend container recreated with another IP is found again after about 10 s, and nginx
  starts even without a backend (`502` until it appears). The request URI is passed on as received, with its
  percent-encoding. `API_UPSTREAM` is scheme, host and port only: with a path or a trailing `/`, every request would go
  to that path. A host name needs a user-defined Docker network (the compose has one; the default bridge has no Docker
  DNS) and is not read from `extra_hosts`; an IP address works anywhere.
- Vite's own CORS middleware is off (`server.cors: false`): it answered every `OPTIONS` with `204` before the proxy, so
  WebDAV clients never saw the backend's `DAV`/`Allow` headers on `/dav`. Same origin needs no CORS.
- For `/api/`, nginx turns off response buffering and uses 1 h timeouts, so downloads stream. The request body in
  `/api/` is limited by `client_max_body_size 1m` (larger gets `413` from nginx and never reaches the backend):
  otherwise anyone, even without auth, could send a gigabyte of JSON, for example to `/api/auth/signin`. Only the
  routes that read the body as a stream have no limit and no request buffering (`client_max_body_size 0`,
  `proxy_request_buffering off`), in separate regex `location`s
  `^/api/(uploads|uploads/sessions/[^/]+|uploads/torrents/file|storages/[^/]+/photo)$` and
  `^/api/public/shares/[^/]+/uploads$`: `POST /api/uploads` (exactly this path; `/api/uploads/sessions`, `/from-url`,
  `/api/uploads/torrents` and the others are under the limit), `PUT /api/uploads/sessions/{id}` (chunks), the `.torrent`
  body `POST /api/uploads/torrents/file`, `PUT /api/storages/{id}/photo` and the public share upload
  `POST /api/public/shares/{token}/uploads`. File bodies
  (`/api/files/{id}/download|thumb`, `/api/tasks/{id}/archive`, `/api/public/shares/{token}/files/{id}/download|thumb`,
  `/api/public/shares/{token}/archives/{id}/download`)
  get `gzip off` in their own `location`. A new streaming backend route must be added to these regexes. WebDAV
  (`/dav` and `/dav/*`, the backend's per-storage drives `/dav/<storage>/`, Basic auth) has its own regex `location ~
  ^/dav(/|$)` with the same streaming settings as uploads (`client_max_body_size 0`, `proxy_request_buffering off`,
  `proxy_buffering off`, 1 h timeouts) plus `gzip off` (`Content-Length`/`Range` intact). It is a regex, not a prefix,
  so `/dav` without a slash is proxied too instead of getting nginx's automatic `301` to `http://…/dav/` (wrong scheme
  behind TLS, and WebDAV clients do not follow it for `PROPFIND`); `/davx` still falls to the SPA. nginx proxies any
  method (`PROPFIND`, `MKCOL`, `LOCK`, ...) and every request header (`Authorization`, `Depth`, `Destination`,
  `Overwrite`, `Lock-Token`, `If`, `Timeout`) as is; the SPA `location /` never sees `/dav` (it would answer `405`). The
  server-level security headers apply as on `/api/` (a CSP does not affect `207` XML read by a WebDAV client). The public page
  `/s/<token>` is served as the SPA by its own `location /s/` (`try_files /index.html =404`, served in place so the
  headers stay; same security headers and `Cache-Control: no-cache` as `/`, plus `X-Robots-Tag: noindex, nofollow`, so a
  link posted publicly is not indexed); `Referrer-Policy: no-referrer` keeps the token out of `Referer`.
- Share tokens in logs: the access log uses `log_format redacted` (the stock `main` fields, but `-` instead of
  `$remote_user`, so the WebDAV Basic auth login is never logged; `Authorization` itself is not a log field) with `$loggable_request` and
  `$loggable_referer` (two `map`s at the top of the template) that replace the path segment after `/s/` and
  `/api/public/shares/` with `***` (`GET /s/***?path=a`, `/api/public/shares/***/files/...`), like the backend's own
  logs; other paths are logged unchanged. The error log cannot be redacted, so the share locations (`/s/` and the three
  `^/api/public/shares/` regexes, listed before the private API regexes) set `error_log … crit`: upstream failures and
  timeouts on share calls (`error` level, they print `request:`, `upstream:` and `referrer:`) are not logged at all,
  every other path keeps the default `notice`. Proxy settings (`Host`, `X-Forwarded-*`, HTTP/1.1, no buffering, 1 h
  timeouts) sit at the `server` level and are inherited by every `/api` location, which only set `proxy_pass` and their
  own body limit / gzip. A request line that fails before a location is chosen (bad request, header timeout) can still
  reach the error log, so keep treating stderr as sensitive.
- Security headers live in `docker/security-headers.conf`, included in `server` and in every `location` that has its
  own `add_header` (`/assets/`, `/fonts/`, `/s/`, `/`): an `add_header` in a `location` cancels the ones inherited from
  `server`. Every `add_header` uses `always` (also on 4xx/5xx). The backend sends the same headers, so the same file
  hides them with `proxy_hide_header`: each header appears exactly once in `/api/` responses (from nginx). The exception
  is `Content-Security-Policy`: the backend CSP (`default-src 'none'`, `sandbox` on downloads) is not hidden, and the
  browser applies both policies at once, so the strictest one wins.
- Also in `security-headers.conf`: `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()` and
  `Cross-Origin-Opener-Policy: same-origin` (the backend has its own, also hidden). `server_tokens off` removes the
  nginx version from `Server` and error pages.
- `X-Forwarded-Proto` to the backend: the outer proxy's value if one arrived, otherwise `$scheme` (`map
  $http_x_forwarded_proto $forwarded_proto` at the top of the template), so behind a TLS proxy the backend sees
  `https`.
- CSP for static files: `default-src 'self'` (scripts, the font, `/api` via `connect-src` all come from the same
  origin, with no CDN or `eval`; the proof-of-work Web Worker `lib/pow.worker.ts` is a same-origin module, allowed
  by `worker-src` falling back to `default-src 'self'`); `style-src 'self' 'unsafe-inline'`, because sonner, Radix Select and
  `react-remove-scroll` insert `<style>` at runtime; `img-src`/`media-src` with `data:`/`blob:` for previews;
  `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`. HSTS:
  `max-age=31536000; includeSubDomains` (browsers honour it only over HTTPS). A new external source (CDN, font,
  iframe) needs a CSP change.
- gzip: static files (`text/html`, CSS, JS, SVG, JSON) from 1 KB with `Vary: Accept-Encoding`; in `/api/`
  `gzip_types` is narrowed to `application/json`; `/files/{id}/download`, `/files/{id}/thumb` and
  `/tasks/{id}/archive` go through a separate regex `location` with `gzip off` (same proxy settings), even if the file
  itself is JSON (nginx never compresses `206` responses): they are sent as is, with `Content-Length` and `Range`.
- The image has two stages (`Dockerfile`): `node` builds `dist/`, `nginxinc/nginx-unprivileged` (non-root, port 8080)
  serves it; the `docker/nginx.conf.template` template fills in `API_UPSTREAM` at startup. `/assets/` are cached for a year (hashed names), `/fonts/` too
  (`immutable`, a `?v=` version in the font URL), everything else is `no-cache` with a fallback to `index.html` (SPA
  routes).
- In production, put HTTPS in front of nginx: the auth cookies are `Secure`.
- The frontend has no `.env`, and the API address is not baked into the build: requests always go to the same origin,
  `/api`.

### API client

`src/lib/api.ts`: `request(method, url, {query, json, body, retry})` adds the `/api` prefix, serializes `json`, maps
`204` → `undefined`, and turns an error into `ApiError(status, errorBody(...))` (`code`, `message`, `details` from the
backend `{"error": …}`; a bare FastAPI `detail` string → `http_error`, a list → `validation_error`; no body →
`http_error` with the status; the same in the XHR upload). Wrappers: `api.get/post/put/patch/del`. Error texts:
`errorMessage` (`validation_error` → "Field "loc": msg" from the first `details` entry, otherwise "Check the entered
data"; `http_error` → the backend `message`; others by `error.<code>` from the dictionary, otherwise `message (code)`;
`TypeError` → "no network"), `errorText` for a task's error body.

### 429 rate_limited

Any endpoint can answer `429` with the body `{"error": {"code": "rate_limited", "message", "retry_after": N}}` and the
header `Retry-After: N`. `toError` puts the value from the body into `body.retry_after`, otherwise the one from the
header (at least 1 s); `retryAfter(error)` returns N only for 429. There is one notification for the whole app:
`notifyRateLimit` is a `toast.error` with a fixed `id` (`RATE_LIMIT_TOAST`), so repeated 429s update the same toast
instead of adding new ones. Deleting a selection replaces it with its own summary (`ui.md`, Trash). Regular error notifications (`showError`, `useAction`) skip 429. Only `/auth/signin`, `/auth/register`,
`/auth/register/challenge` (`NO_RATE_TOAST`) and the public share unlock and archive routes `/public/shares/<token>/unlock|archives[/<id>]` (`NO_RATE_TOAST_PATTERN`) show no toast: sign-in, registration, the unlock form and the public archive button show the 429 inline with a countdown; the other `/auth/*` calls (password, sessions) show the
shared toast. Sending a file (XHR in `lib/upload.ts`) shows the same toast and repeats the file after the wait (`retryLimited`, `uploads-and-tasks.md`), and so does the per-user Telegram write
budget (`TELEGRAM_WRITE_USER`: storage edits/photo/delete, file and folder deletes answer a plain `429 rate_limited`).

Quotas are not rate limits: `429 send_quota_exceeded` (`retry_after`, `limit`, `window`; the Telegram send quota) and
`429 too_many_upload_sessions` (`limit`), `429 daily_upload_limit` (`retry_after`, `limit`, `used` in bytes; the
per-user daily upload volume of the Telegram guard: «Daily upload limit reached: used of limit, again in …») and
`429 telegram_limit` (`retry_after`, `limit`; the account-wide daily channel budget) are not counted by `retryAfter` (`QUOTA_CODES`): no shared toast and no
retries, the error is shown by the usual `showError`/`useAction` with its own phrase. `errorParams` fills `limit` (as a
number for `send_quota_exceeded`/`too_many_upload_sessions`/`too_many_items`/`telegram_limit`, otherwise as a size), `used` (a size),
`window` and `retry` (`formatSpan`: in words, at most two units, such as "1 d", "1 min 30 s") into the phrases; the
same goes for `507 temp_quota_exceeded` (`limit`, `used`). A `413` without a JSON body (nginx cuts `/api/` at 1 MiB) is
read as `body_too_large`, like the API's answer to a body over `APP_MAX_BODY_SIZE`.

```mermaid
sequenceDiagram
    autonumber
    participant Q as useQuery (polling)
    participant R as request()
    participant B as Backend
    participant T as sonner
    Q->>R: queryFn
    R->>B: GET …
    B-->>R: 429, retry_after = N
    R->>T: toast id=rate-limited "retry in N s"
    R-->>Q: throw ApiError(429)
    Note over Q: queryRetry: 429 gets up to RATE_LIMIT_RETRIES (3) retries,<br/>queryRetryDelay = N s; while a retry is pending,<br/>refetchInterval sends no new requests (a fetch is in flight)
    Q->>R: retry after N s
```

`main.tsx` sets `retry: queryRetry`, `retryDelay: queryRetryDelay` for all queries; other errors behave as before (4xx
not retried, 5xx/network up to two times, delay 2ⁿ s). Mutations are not retried (file uploads are, see above).

### Auth and session refresh

```mermaid
sequenceDiagram
    autonumber
    participant C as Component / useQuery
    participant R as request() lib/api.ts
    participant F as refreshSession()
    participant B as Backend /api
    participant L as Layout

    C->>R: api.get('/users/me')
    R->>B: GET /api/users/me (cookie access)
    B-->>R: 401
    alt url is not /auth/signin, /auth/refresh, /auth/logout, /auth/register(/challenge), code is not invalid_credentials and retry !== false
        R->>F: refreshSession()
        Note over F: parallel 401s wait for the same<br/>refreshing promise, other tabs for<br/>the Web Lock tcloud-refresh
        F->>B: POST /api/auth/refresh (cookie refresh)
        alt refresh ok
            B-->>F: 200, new cookies
            F-->>R: true
            R->>B: repeat the original request
            B-->>R: 200
            R-->>C: data
        else network error, 5xx, 429
            F-->>R: throw TypeError / ApiError(status)
            R-->>C: the same error, no /login, queryRetry repeats it
        else signed out
            B-->>F: 401 or 403
            F-->>R: false
            R-->>C: throw ApiError(401)
            alt request /users/me
                C-->>L: useMe().error.status === 401
                L->>L: Navigate /login, state.from
            else any other request or mutation
                C-->>L: QueryCache / MutationCache onError → leaveOn401
                L->>L: queryClient.clear(), navigate /login, state.from
            end
        end
    end
```

```mermaid
sequenceDiagram
    autonumber
    participant P as LoginPage
    participant B as Backend /api
    participant Q as QueryClient
    P->>B: POST /api/auth/signin {login, password}
    alt success
        B-->>P: 200 + cookie access/refresh
        P->>Q: queryClient.clear()
        P->>P: navigate(state.from ?? '/', replace)
    else error
        B-->>P: ApiError(code, retry_after?)
        P->>P: describeError / retryAfterOf (lib/auth.ts), countdown
    end
```

- Only one tab refreshes at a time: `refreshSession()` sends the request inside `navigator.locks.request('tcloud-refresh')`.
  The backend rotates the refresh token and treats a second use of the old one as theft, ending every session of the
  user. The browser attaches cookies when the request is sent, so a tab that waited for the lock sends the already
  rotated cookie. Web Locks exist only in a secure context (HTTPS or localhost); over plain HTTP only the per-tab
  `refreshing` promise is left, and two tabs can still collide.
- A `401` from `/users/me` leads to `/login` through `Layout` (`Navigate`, `state.from`). A `401` from any other query or
  mutation (after the refresh already failed) is caught by `QueryCache`/`MutationCache` `onError` in `main.tsx` →
  `leaveOn401` (`lib/api.ts`): `queryClient.clear()` and `router.navigate('/login', {replace, state.from})`. It does not
  fire for `invalid_credentials` (wrong password), when already on `/login`, or on the public share page `/s/…` (its
  `401 share_password_required` means "show the password form", never "sign in").
- `401 invalid_credentials` (a wrong current password on `/auth/password`) is no session problem: `request()` neither
  refreshes nor repeats it, because every attempt counts towards the backend's limit.
- Only a `401` or `403` from `/auth/refresh` means signed out (`refreshSession()` returns `false`). Any other failure is
  thrown to the caller as a temporary network or server error, so the user keeps the page and the session; a `429` shows
  the shared toast.
- `GET /api/health` without a valid access cookie answers with the public `{status}` (200, no `workers`): `fetchHealth`
  (`hooks/use-health.ts`) then calls `refreshSession()` and repeats the request once, and if the answer is public again,
  throws `ApiError(401, token_expired)`.
- A file upload over XHR (`uploadFile`, `lib/upload.ts`) does the same single `refreshSession()` and retry;
  a temporary refresh failure repeats the part of a chunked upload like any other transient error.
- Downloads and previews are plain links `/api/files/{id}/download`, `/api/tasks/{id}/archive`,
  `/api/files/{id}/thumb`: the cookies go along on their own, and no refresh is done for them.

## Window events

Communication between unrelated parts of the tree without shared state.

| Event | Sent by | Listened to by |
|---|---|---|
| `tcloud:folder-action` (`FOLDER_ACTION`, `lib/commands.ts`) | `CommandPalette` (`runFolderAction`) | `FolderView`: upload files/folder/by URL, new folder, archive |
| `tcloud:palette` (`OPEN_PALETTE`) | buttons in the header/panel (`openPalette`) | `CommandPalette` |
| `tcloud:task-finished` (`TASK_EVENT`, `lib/features.ts`) | `TaskWatcher` when a task finishes | `components/extras.tsx` (sounds) |

## Languages (i18n)

An in-house module without dependencies, `src/lib/i18n.ts`. `<html translate="no">` in `index.html` (`lang` is set by
`applySettings` in `main.tsx`): browser auto-translation rewrites DOM nodes, and React then crashes on the next update
(`removeChild`/`insertBefore`); the UI is bilingual anyway.

```mermaid
flowchart LR
    set["interface.language<br/>(null = browser)"] --> resolve["resolveLang(setting, navigator.language)<br/>ru* → ru, otherwise en"]
    resolve --> setLang["setLang(lang)<br/>main.tsx applySettings"]
    setLang --> htmlLang["html lang"]
    setLang --> useLang["useLang()"]
    useLang --> remount["App: AppRoutes key=lang<br/>remount"]
    remount --> tcall["t(key, params)<br/>dictionary ru.ts / en.ts"]
```

- Dictionaries: `src/lib/locales/ru.ts` defines the `Key` type, `en.ts` is a `Record<Key, Entry>`; `tsc` and
  `src/lib/i18n.test.ts` check that keys and placeholders match.
- `translate`: a key missing in the language → Russian → the key itself. Plurals are an object
  `{one, few, many, other}`, the form picked by `Intl.PluralRules(lang)` from `params.n`. Placeholders are `{name}`.
- Module constants store keys, not text (the text is computed after the remount). `tAll` joins the translation in both
  languages, for the `keywords` of Ctrl+K commands.
- Dates (`formatDate`), sizes (`formatBytes`, decimal separator) and name sorting (`Intl.Collator`) follow the current
  language. The RU/EN switch is in the sidebar profile next to the theme, plus the "Language" item on `/settings`.
- Backend errors are translated by `code` (`error.<code>` in `errorMessage`/`errorText`, own phrases in
  `describeError`, `archiveError`, `settingsError`); an unknown code is shown as is. Departure Mono covers Latin and
  Cyrillic (including ё, №, «», —, arrows).
- Before the `/users/me` answer, the language comes from `tcloud.mirror` (see [data-flow.md](data-flow.md#settings)) or
  the browser.
