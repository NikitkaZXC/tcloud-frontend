# tcloud-frontend documentation

Start at [README.md](../README.md) (overview, diagram, endpoints, quick start). This folder explains how everything
works, with Mermaid diagrams checked against the code.

| File | Topic |
|---|---|
| [architecture.md](architecture.md) | startup, providers, routes, the `Layout` shell, the `/api` proxy and nginx, auth and refresh, 429, window events, i18n |
| [data-flow.md](data-flow.md) | TanStack Query keys, the invalidation map, stores outside Query, settings: loading, merging, optimistic saving, migration |
| [uploads-and-tasks.md](uploads-and-tasks.md) | upload entry points, XHR sending, chunked uploads, name conflicts, task tracking, `TaskWatcher`, statuses |
| [ui.md](ui.md) | pages and features: sign-in, Telegram, navigation, search, folder listing, settings, dashboard, read/write lamps, extras |
| [theming.md](theming.md) | style, dark and light themes, `.light`, tokens, typography, animations |

## Running on a server

`docker-compose.prod.yml` (project `tcloud-frontend`) runs one service, container `tcloud-frontend`, from
`ghcr.io/nikitkazxc/tcloud-frontend:${FRONTEND_VERSION:-latest}`; nothing is built on the server. Settings come from
`.env` (see `.env.example`, all optional): `FRONTEND_VERSION`, `BACKEND_NETWORK` (default `tcloud_default`, the
default network of the backend compose project `tcloud`), `API_UPSTREAM` (default `http://app:8000`).

- nginx (`nginxinc/nginx-unprivileged`, the official NGINX image built to run as uid 101) listens on port 8080 inside
  the container; no host port is published. The compose adds `read_only: true` with tmpfs for `/tmp` (pid, temp files)
  and `/etc/nginx/conf.d` (the rendered template), `cap_drop: [ALL]` and `no-new-privileges`: the master process is not
  root, so it needs no capabilities.
- Base images in the `Dockerfile` are pinned by digest (`name:tag@sha256:…`); Dependabot (`.github/dependabot.yml`,
  ecosystem `docker`, monthly, one grouped PR) moves tag and digest together.
- Networks: the external backend network (reaches the API as `app`, so `tcloud-backend` must be up first) and
  `tcloud-edge` (subnet `172.31.250.0/24`), created by this compose; `tcloud-nginx` joins it as external and proxies
  to `http://tcloud-frontend:8080`. The port changed from 80 with the unprivileged image: deploy this repo and
  `tcloud-nginx` together (backend `docs/deployment.md`, "Upgrading an existing server to the hardened compose").
- `restart: unless-stopped`, json-file logs (10 MB × 3), healthcheck `wget` of `http://127.0.0.1:8080/`.
- `Makefile` (`make help`): `up` (`pull` + `up -d`), `update` (same; recreates the container when the image changed), `down`,
  `logs`, `build-local` (builds the `Dockerfile` as tag `local` and runs it with `FRONTEND_VERSION=local`).
- The GHCR package must be public, or the server needs `docker login ghcr.io`.

## Development

- CI (`.github/workflows/ci.yml`) on push to `main` and on pull requests (a new run cancels the previous one,
  read-only token): `npm ci`, `npm audit --omit=dev --audit-level=high`, `npm run lint`, `npm test`, `npm run build` on
  Node 26 (same as the `Dockerfile` and `docker-compose.dev.yml`; bump them together). Locally: `make lint`, `make test`,
  `make build`.
- Every action is pinned by full commit SHA with the version in a comment (`@<sha> # vX.Y.Z`); update both
  together. Look up a SHA with `git ls-remote https://github.com/<owner>/<repo> refs/tags/<tag>`.
- Release (`.github/workflows/release-please.yml`, release-please, `release-type: node`): every push to `main` updates
  a release PR built from Conventional Commits (every version part is one digit: the patch grows whatever
  the commit types, 1.0.9 → 1.1.0, 1.9.9 → 2.0.0; the `bump` step picks `release-please-config.json`,
  `release-please-config.minor.json` or `release-please-config.major.json` by the manifest, they differ only in
  `versioning` and CI compares them) that bumps `package.json`,
  `package-lock.json`, `.release-please-manifest.json` and `CHANGELOG.md`. Merging it tags `vX.Y.Z`, creates the GitHub
  release and calls `.github/workflows/release.yml` in the same run, which builds the `Dockerfile` and pushes
  `ghcr.io/nikitkazxc/tcloud-frontend:{X.Y.Z,X.Y,latest}` with OCI labels. `release.yml` also runs on a pushed `v*.*.*`
  tag (a tag made by `GITHUB_TOKEN` triggers nothing, hence the call). Never bump the version or edit released
  `CHANGELOG.md` entries by hand.
- Tested in Chrome and Safari (WebKit); Firefox has not been tested.

Rule: a code change that alters a flow shown in a diagram updates the document and the diagram in the same commit.
The backend API is documented in [tcloud-backend/docs](https://github.com/NikitkaZXC/tcloud-backend/tree/main/docs).
