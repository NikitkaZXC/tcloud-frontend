# tcloud-frontend

[![CI](https://github.com/NikitkaZXC/tcloud-frontend/actions/workflows/ci.yml/badge.svg)](https://github.com/NikitkaZXC/tcloud-frontend/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/NikitkaZXC/tcloud-frontend)](https://github.com/NikitkaZXC/tcloud-frontend/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

[English](README.md) | **Русский**

Веб-интерфейс для [tcloud-backend](https://github.com/NikitkaZXC/tcloud-backend) — файлового хранилища поверх каналов Telegram. Хранилища, папки
и файлы; загрузки с устройства (большие — частями, с продолжением), папками, по ссылкам и торрентами, с шифрованием; поиск;
архивы; отслеживание задач; пользователи, доступы, API-ключи; вход в Telegram (root); дашборд с состоянием системы.
Интерфейс на русском и английском, пиксельный стиль, тёмная и светлая темы.

Vite + React 19 + TypeScript, Tailwind v4 + shadcn/ui, TanStack Query, react-router.

```mermaid
flowchart LR
    browser["Браузер"] --> app["React SPA<br/>App → Layout → pages/"]
    app --> query["TanStack Query<br/>hooks/use-*"]
    query --> client["lib/api.ts<br/>request: /api, cookie, refresh на 401"]
    app -- "XHR загрузки" --> upload["lib/upload.ts"]
    app -- "ссылки download / archive / thumb" --> proxy
    client --> proxy["/api<br/>dev: Vite proxy · Docker: nginx"]
    upload --> proxy
    proxy -- "Host сохранён" --> backend["tcloud-backend<br/>FastAPI"]
```

## Основные ручки

Страницы (`src/App.tsx`): `/login`, `/register`, `/dashboard`, `/files` (хранилища; `?path=` — папка), `/search`, `/tasks`, `/trash`,
`/drives` (сетевые диски), `/invitations` (пользователи), `/account`, `/settings`, `/users`, `/users/:id` (admin), `/telegram` (root), `/s/:token` (публичная ссылка, без аккаунта).

| Ручка бэкенда (`/api…`) | Зачем |
|---|---|
| `POST /auth/signin`, `/auth/refresh`, `/auth/logout` | вход, обновление cookie, выход |
| `GET /auth/register/challenge`, `POST /auth/register` | самостоятельная регистрация с proof-of-work, ждёт одобрения |
| `GET /users/me`, `GET/PATCH/DELETE /account/settings` | текущий пользователь и его настройки |
| `GET /account`, `GET /health` | лимиты Telegram и каналов, состояние системы |
| `GET/POST /storages`, `PATCH/DELETE /storages/{id}`, `POST /storages/{id}/clear`, `GET /storages/activity` | личные и дополнительные хранилища, очистка, лампы чтения/записи |
| `GET/POST/DELETE /folders` | листинг (курсор, сортировка), новая папка, удаление |
| `GET /files/search`, `/files/search/mimes`, `DELETE /files/{id}` | поиск, форматы, удаление файла |
| `GET/DELETE /trash`, `POST /trash/{id}/restore`, `DELETE /trash/{id}` | корзина: список, восстановление, удаление навсегда, очистка |
| `GET /files/{id}/download`, `/files/{id}/thumb` | скачивание, миниатюра |
| `POST /uploads`, `/uploads/sessions` (+ `PUT/GET/DELETE /{id}`), `/uploads/batch` | загрузка файла, частями, по ссылкам |
| `POST /uploads/torrents` (+ `/file`), `GET/DELETE /uploads/torrents/{id}`, `POST …/{id}/start`, `GET /tasks?batch_id=` | торренты: добавление, выбор файлов, прогресс |
| `POST /folders/archive`, `/folders/archive/selection`, `GET /tasks/{id}/archive` | архив папки или выбранного |
| `GET /tasks?ids=`, `/tasks/counts`, `POST /tasks/{id}/cancel\|retry\|priority` | задачи браузера |
| `GET/POST /users`, `POST /users/{id}/approve`, `/users/{id}/grants`, `/users/{id}/api-keys` | пользователи, одобрение заявок, доступы, ключи |
| `GET/PUT /storages/{id}/grants` (`PUT` = приглашение, `202`), `PATCH/DELETE /storages/{id}/grants/{grant_id}`, `GET /storages/{id}/invitations`, `DELETE …/invitations/{id}` | владельцы приглашают людей и управляют доступами |
| `GET /invitations`, `POST /invitations/{id}/accept`, `DELETE /invitations/{id}` | приглашённый принимает или отклоняет |
| `POST/GET /shares`, `PATCH/DELETE /shares/{id}`, `POST /shares/close`, `GET /storages/{id}/shares` | публичные ссылки, закрытие доступа |
| `GET /storages/{id}/access?path=` | кто имеет доступ к хранилищу или папке (панель «Доступ») |
| `GET /webdav/drives`, `GET/POST /webdav/drives/{id}/password` | сетевые диски WebDAV: адреса, показ и смена пароля диска |
| `GET /public/shares/{token}` (+ `/unlock`, `/items`, `/files/{id}/download\|thumb`, `/uploads`, `/archives`, `/archives/{id}[/download]`) | публичная страница `/s/:token` |
| `GET /telegram`, `POST /telegram/{session}/qr\|code\|sign-in\|password\|logout` | вход в три сессии Telegram |

Полный API — `../tcloud-backend/docs/`, типы ответов — `src/lib/types.ts`.

## Быстрый старт

Для разработки нужны только Docker и запущенный бэкенд: Vite работает в контейнере `node:26-alpine`
(`docker-compose.dev.yml`, исходники смонтированы, `node_modules` в именованном томе), `.env` не нужен.

```bash
(cd ../tcloud-backend && make dev-up-all)   # API на 127.0.0.1:8000
make dev                                    # http://localhost:5173 с HMR, /api, /dav/ → host.docker.internal:8000 (API_URL=... чтобы сменить)
```

Вход — пользователем tcloud (root: `ROOT_LOGIN` / `ROOT_PASSWORD` из `.env` бэкенда).

На сервере ничего не собирается: `make up` скачивает `ghcr.io/nikitkazxc/tcloud-frontend:${FRONTEND_VERSION:-latest}`
(настройки в `.env` из `.env.example`). Порядок запуска:

```bash
cd tcloud-backend && make up      # 1. API как `app` в tcloud_default
cd tcloud-frontend && make up     # 2. nginx с интерфейсом, создаёт tcloud-edge
cd tcloud-nginx && make up        # 3. HTTPS снаружи, подключается к tcloud-edge
```

## Команды

| Команда | Что делает |
|---|---|
| `make up` | скачать образ и запустить `tcloud-frontend` |
| `make update` | то же, что `up`: пересоздаёт контейнер с новым образом |
| `make down` | остановить и удалить контейнер |
| `make logs` | логи в реальном времени |
| `make build-local` | собрать `:local` из `Dockerfile` и запустить |
| `make dev` / `make dev-logs` / `make dev-down` | Vite с HMR в Docker |
| `make lint` / `make test` / `make build` | oxlint / vitest (2 воркера) / `tsc -b` + `vite build` |
| `make install` / `make npm ARGS="..."` | `npm ci` в том / любая команда npm в том же контейнере |
| `make help` | список команд |

## Документация

[docs/](docs/README.md) (на английском): [архитектура, авторизация, nginx, i18n](docs/architecture.md) ·
[запросы, инвалидации, настройки](docs/data-flow.md) · [загрузки и задачи](docs/uploads-and-tasks.md) ·
[страницы и функции](docs/ui.md) · [темы и стиль](docs/theming.md) · [сервер, CI, релизы](docs/README.md#running-on-a-server)

```
src/lib/ логика и api · src/hooks/ запросы · src/components/ UI (ui/ — shadcn) · src/pages/ страницы · docker/ nginx
```

[Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [MIT License](LICENSE)
