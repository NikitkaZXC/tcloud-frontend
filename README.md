# tcloud-frontend

[![CI](https://github.com/NikitkaZXC/tcloud-frontend/actions/workflows/ci.yml/badge.svg)](https://github.com/NikitkaZXC/tcloud-frontend/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/NikitkaZXC/tcloud-frontend)](https://github.com/NikitkaZXC/tcloud-frontend/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

**English** | [Русский](README.ru.md)

Web UI for [tcloud-backend](https://github.com/NikitkaZXC/tcloud-backend), a file storage built on top of Telegram
channels. Storages, folders and files; uploads from the device (large files in resumable chunks), whole folders, by
URL and from torrents, with encryption; search; archives; task tracking; users, access grants, API keys; Telegram sign-in (root); a
dashboard with system health. The UI is in Russian and English, pixel style, dark and light themes.

Vite + React 19 + TypeScript, Tailwind v4 + shadcn/ui, TanStack Query, react-router.

```mermaid
flowchart LR
    browser["Browser"] --> app["React SPA<br/>App → Layout → pages/"]
    app --> query["TanStack Query<br/>hooks/use-*"]
    query --> client["lib/api.ts<br/>request: /api, cookie, refresh on 401"]
    app -- "XHR uploads" --> upload["lib/upload.ts"]
    app -- "download / archive / thumb links" --> proxy
    client --> proxy["/api<br/>dev: Vite proxy · Docker: nginx"]
    upload --> proxy
    proxy -- "Host preserved" --> backend["tcloud-backend<br/>FastAPI"]
```

## Main endpoints

Pages (`src/App.tsx`): `/login`, `/register`, `/dashboard`, `/files` (storages; `?path=` is a folder), `/search`, `/tasks`, `/trash`,
`/drives` (network drives), `/invitations` (users), `/account`, `/settings`, `/users`, `/users/:id` (admin), `/telegram` (root), `/s/:token` (public share link, no account).

| Backend endpoint (`/api…`) | Purpose |
|---|---|
| `POST /auth/signin`, `/auth/refresh`, `/auth/logout` | sign in, refresh the cookie, sign out |
| `GET /auth/register/challenge`, `POST /auth/register` | self-registration with proof-of-work, waits for approval |
| `GET /users/me`, `GET/PATCH/DELETE /account/settings` | current user and their settings |
| `GET /account`, `GET /health` | Telegram and channel limits, system health |
| `GET/POST /storages`, `PATCH/DELETE /storages/{id}`, `POST /storages/{id}/clear`, `GET /storages/activity` | personal and extra storages, clearing, read/write lamps |
| `GET/POST/DELETE /folders` | listing (cursor, sorting), new folder, delete |
| `GET /files/search`, `/files/search/mimes`, `DELETE /files/{id}` | search, formats, delete a file |
| `GET/DELETE /trash`, `POST /trash/{id}/restore`, `DELETE /trash/{id}` | trash: list, restore, delete forever, empty |
| `GET /files/{id}/download`, `/files/{id}/thumb` | download, thumbnail |
| `POST /uploads`, `/uploads/sessions` (+ `PUT/GET/DELETE /{id}`), `/uploads/batch` | file upload, chunked, by URL |
| `POST /uploads/torrents` (+ `/file`), `GET/DELETE /uploads/torrents/{id}`, `POST …/{id}/start`, `GET /tasks?batch_id=` | torrents: add, choose files, progress |
| `POST /folders/archive`, `/folders/archive/selection`, `GET /tasks/{id}/archive` | archive a folder or a selection |
| `GET /tasks?ids=`, `/tasks/counts`, `POST /tasks/{id}/cancel\|retry\|priority` | browser tasks |
| `GET/POST /users`, `POST /users/{id}/approve`, `/users/{id}/grants`, `/users/{id}/api-keys` | users, sign-up approval, grants, keys |
| `GET/PUT /storages/{id}/grants` (`PUT` = invite, `202`), `PATCH/DELETE /storages/{id}/grants/{grant_id}`, `GET /storages/{id}/invitations`, `DELETE …/invitations/{id}` | storage owners invite people and manage grants |
| `GET /invitations`, `POST /invitations/{id}/accept`, `DELETE /invitations/{id}` | invitee accepts or declines |
| `POST/GET /shares`, `PATCH/DELETE /shares/{id}`, `POST /shares/close`, `GET /storages/{id}/shares` | public share links, close access |
| `GET /storages/{id}/access?path=` | who has access to a storage or folder (access panel) |
| `GET /webdav/drives`, `GET/POST /webdav/drives/{id}/password` | WebDAV network drives: addresses, show or change the drive password |
| `GET /public/shares/{token}` (+ `/unlock`, `/items`, `/files/{id}/download\|thumb`, `/uploads`, `/archives`, `/archives/{id}[/download]`) | the public `/s/:token` page |
| `GET /telegram`, `POST /telegram/{session}/qr\|code\|sign-in\|password\|logout` | sign-in for the three Telegram sessions |

Full API: [tcloud-backend docs](https://github.com/NikitkaZXC/tcloud-backend/tree/main/docs); response types:
`src/lib/types.ts`.

## Quick start

Development needs only Docker and a running backend: Vite runs in a `node:26-alpine` container
(`docker-compose.dev.yml`, sources bind-mounted, `node_modules` in a named volume) and needs no `.env`.

```bash
(cd ../tcloud-backend && make dev-up-all)   # API on 127.0.0.1:8000
make dev                                    # http://localhost:5173 with HMR, /api, /dav/ → host.docker.internal:8000 (API_URL=... to change)
```

Sign in as a tcloud user (root: `ROOT_LOGIN` / `ROOT_PASSWORD` from the backend `.env`).

On a server nothing is built: `make up` pulls `ghcr.io/nikitkazxc/tcloud-frontend:${FRONTEND_VERSION:-latest}`
(settings in `.env` from `.env.example`). Start in this order:

```bash
cd tcloud-backend && make up      # 1. API as `app` on tcloud_default
cd tcloud-frontend && make up     # 2. nginx with the UI, creates tcloud-edge
cd tcloud-nginx && make up        # 3. HTTPS in front, joins tcloud-edge
```

## Commands

| Command | What it does |
|---|---|
| `make up` | pull the image and start `tcloud-frontend` |
| `make update` | same as `up`: recreates the container whose image changed |
| `make down` | stop and remove the container |
| `make logs` | follow the logs |
| `make build-local` | build `:local` from the `Dockerfile` and run it |
| `make dev` / `make dev-logs` / `make dev-down` | Vite with HMR in Docker |
| `make lint` / `make test` / `make build` | oxlint / vitest (2 workers) / `tsc -b` + `vite build` |
| `make install` / `make npm ARGS="..."` | `npm ci` into the volume / any npm command in the same container |
| `make help` | list the commands |

## Documentation

[docs/](docs/README.md): [architecture, auth, nginx, i18n](docs/architecture.md) ·
[queries, invalidation, settings](docs/data-flow.md) · [uploads and tasks](docs/uploads-and-tasks.md) ·
[pages and features](docs/ui.md) · [themes and style](docs/theming.md) · [server, CI, releases](docs/README.md#running-on-a-server)

```
src/lib/ logic and api · src/hooks/ queries · src/components/ UI (ui/ is shadcn) · src/pages/ pages · docker/ nginx
```

[Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [MIT License](LICENSE)
