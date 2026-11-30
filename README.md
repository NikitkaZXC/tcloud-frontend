# tcloud-frontend

[![CI](https://github.com/NikitkaZXC/tcloud-frontend/actions/workflows/ci.yml/badge.svg)](https://github.com/NikitkaZXC/tcloud-frontend/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/NikitkaZXC/tcloud-frontend)](https://github.com/NikitkaZXC/tcloud-frontend/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

**English** · [Русский](README.ru.md)

Web UI for [tcloud-backend](https://github.com/NikitkaZXC/tcloud-backend), a file storage built on top of Telegram
channels. Storages, folders and files; uploads from the device (large files in resumable chunks), whole folders and by
URL, with encryption; search; archives; task tracking; users, access grants, API keys; Telegram sign-in (root); a
dashboard with system health. The UI is in Russian and English, pixel style, six themes.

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

Pages (`src/App.tsx`): `/login`, `/dashboard`, `/files` (storages; `?path=` is a folder), `/search`, `/tasks`,
`/account`, `/settings`, `/users`, `/users/:id` (admin), `/telegram` (root).

| Backend endpoint (`/api…`) | Purpose |
|---|---|
| `POST /auth/signin`, `/auth/refresh`, `/auth/logout` | sign in, refresh the cookie, sign out |
| `GET /users/me`, `GET/PATCH/DELETE /account/settings` | current user and their settings |
| `GET /account`, `GET /health` | Telegram and channel limits, system health |
| `GET/POST /storages`, `PATCH/DELETE /storages/{id}`, `GET /storages/activity` | storages, read/write lamps |
| `GET/POST/DELETE /folders` | listing (cursor, sorting), new folder, delete |
| `GET /files/search`, `/files/search/mimes`, `DELETE /files/{id}` | search, formats, delete a file |
| `GET /files/{id}/download`, `/files/{id}/thumb` | download, thumbnail |
| `POST /uploads`, `/uploads/sessions` (+ `PUT/GET/DELETE /{id}`), `/uploads/batch` | file upload, chunked, by URL |
| `POST /folders/archive`, `/folders/archive/selection`, `GET /tasks/{id}/archive` | archive a folder or a selection |
| `GET /tasks?ids=`, `/tasks/counts`, `POST /tasks/{id}/cancel\|retry\|priority` | browser tasks |
| `GET/POST /users`, `/users/{id}/grants`, `/users/{id}/api-keys` | users, grants, keys |
| `GET /telegram`, `POST /telegram/{session}/qr\|code\|sign-in\|password\|logout` | sign-in for the three Telegram sessions |

Full API: [tcloud-backend docs](https://github.com/NikitkaZXC/tcloud-backend/tree/main/docs); response types:
`src/lib/types.ts`.

## Quick start

Requires only Docker and a running backend: development runs in a `node:26-alpine` container (`docker-compose.dev.yml`, sources bind-mounted, `node_modules` in a named volume, installed by `npm ci` on start whenever `package-lock.json` changed). There is no `.env` of its own.

```bash
(cd ../tcloud-backend && make dev-up-all)   # API on 127.0.0.1:8000
make dev           # http://localhost:5173 with HMR, /api → host.docker.internal:8000 (API_URL=... to change)
make dev-logs      # follow Vite logs
make dev-down      # stop
make lint          # oxlint
make test          # vitest (2 workers)
make build         # tsc + build into dist/
make install       # npm ci into the volume
make npm ARGS="run test:cov"   # any npm command in the same container

docker build -t tcloud-frontend .
docker run -p 8080:80 -e API_UPSTREAM=http://app:8000 tcloud-frontend
```

Prebuilt image (published by release-please when its release PR is merged, see [docs](docs/README.md)):

```bash
docker run -p 8080:80 -e API_UPSTREAM=http://app:8000 ghcr.io/nikitkazxc/tcloud-frontend:latest
```

Sign in as a tcloud user (root: `ROOT_LOGIN` / `ROOT_PASSWORD` from the backend `.env`). In production, put HTTPS in
front of nginx (the cookie is `Secure`).

## Running on a server

No build: `make up` pulls `ghcr.io/nikitkazxc/tcloud-frontend` and starts the `tcloud-frontend` container
(`docker-compose.prod.yml`, settings in `.env`, see `.env.example`). Start in this order:

```bash
cd tcloud-backend && make up      # API as `app` on the tcloud_default network
cd tcloud-frontend && make up     # nginx with the UI, creates the tcloud-edge network
cd tcloud-nginx && make up        # HTTPS in front, joins tcloud-edge
```

`make update` pulls a newer image and recreates the container, `make logs`, `make down`; `make build-local` builds the
image from the `Dockerfile` instead. Details: [docs](docs/README.md#running-on-a-server).

## Documentation

[docs/](docs/README.md): [architecture, auth, nginx, i18n](docs/architecture.md) ·
[queries, invalidation, settings](docs/data-flow.md) · [uploads and tasks](docs/uploads-and-tasks.md) ·
[pages and features](docs/ui.md) · [themes and style](docs/theming.md)

```
src/lib/ logic and api · src/hooks/ queries · src/components/ UI (ui/ is shadcn) · src/pages/ pages · docker/ nginx
```

[Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [MIT License](LICENSE)
