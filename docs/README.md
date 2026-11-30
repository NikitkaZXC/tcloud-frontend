# tcloud-frontend documentation

Start at [README.md](../README.md) (overview, diagram, endpoints, quick start). This folder explains how everything
works, with Mermaid diagrams checked against the code.

| File | Topic |
|---|---|
| [architecture.md](architecture.md) | startup, providers, routes, the `Layout` shell, the `/api` proxy and nginx, auth and refresh, 429, window events, i18n |
| [data-flow.md](data-flow.md) | TanStack Query keys, the invalidation map, stores outside Query, settings: loading, merging, optimistic saving, migration |
| [uploads-and-tasks.md](uploads-and-tasks.md) | upload entry points, XHR sending, chunked uploads, name conflicts, task tracking, `TaskWatcher`, statuses |
| [ui.md](ui.md) | pages and features: sign-in, Telegram, navigation, search, folder listing, settings, dashboard, read/write lamps, extras |
| [theming.md](theming.md) | style, themes and presets, `data-theme`/`.light`, tokens, typography, animations, how to add a theme |

## Running on a server

`docker-compose.prod.yml` (project `tcloud-frontend`) runs one service, container `tcloud-frontend`, from
`ghcr.io/nikitkazxc/tcloud-frontend:${FRONTEND_VERSION:-latest}`; nothing is built on the server. Settings come from
`.env` (see `.env.example`, all optional): `FRONTEND_VERSION`, `BACKEND_NETWORK` (default `tcloud_default`, the
default network of the backend compose project `tcloud`), `API_UPSTREAM` (default `http://app:8000`).

- nginx listens on port 80 inside the container; no host port is published.
- Networks: the external backend network (reaches the API as `app`, so `tcloud-backend` must be up first) and
  `tcloud-edge` (subnet `172.31.250.0/24`), created by this compose; `tcloud-nginx` joins it as external and proxies
  to `http://tcloud-frontend:80`.
- `restart: unless-stopped`, json-file logs (10 MB × 3), healthcheck `wget` of `/`.
- `Makefile`: `up` (`pull` + `up -d`), `update` (same; recreates the container when the image changed), `down`,
  `logs`, `build-local` (builds the `Dockerfile` as tag `local` and runs it with `FRONTEND_VERSION=local`).
- The GHCR package must be public, or the server needs `docker login ghcr.io`.

## Development

- CI (`.github/workflows/ci.yml`) on push to `main` and on pull requests (a new run cancels the previous one): `npm ci`,
  `npm run lint`, `npm test`, `npm run build` on Node 26 (same as the `Dockerfile`; bump both together).
- Release (`.github/workflows/release-please.yml`, release-please, `release-type: node`): every push to `main` updates
  a release PR built from Conventional Commits (`feat:` = minor, `fix:` = patch, `!` = major) that bumps `package.json`,
  `package-lock.json`, `.release-please-manifest.json` and `CHANGELOG.md`. Merging it tags `vX.Y.Z`, creates the GitHub
  release and, in the same run, builds the `Dockerfile` and pushes `ghcr.io/nikitkazxc/tcloud-frontend:{X.Y.Z,X.Y,latest}`
  (a tag pushed with `GITHUB_TOKEN` triggers no other workflow, so there is no separate tag workflow; a failed image
  push is retried with "Re-run failed jobs").
- Dependabot (`.github/dependabot.yml`) updates npm, the `Dockerfile` base images and GitHub Actions once a month: all
  updates of an ecosystem in one PR, at most 2 open PRs per ecosystem.
- Tested in Chrome and Safari (WebKit); Firefox has not been tested.

Rule: a code change that alters a flow shown in a diagram updates the document and the diagram in the same commit.
The backend API is documented in [tcloud-backend/docs](https://github.com/NikitkaZXC/tcloud-backend/tree/main/docs).
