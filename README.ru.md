# tcloud-frontend

[English](README.md) · **Русский**

Веб-интерфейс для [tcloud-backend](https://github.com/NikitkaZXC/tcloud-backend) — файлового хранилища поверх каналов Telegram. Хранилища, папки
и файлы; загрузки с устройства (большие — частями, с продолжением), папками и по ссылкам, с шифрованием; поиск;
архивы; отслеживание задач; пользователи, доступы, API-ключи; вход в Telegram (root); дашборд с состоянием системы.
Интерфейс на русском и английском, пиксельный стиль, шесть тем.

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

Страницы (`src/App.tsx`): `/login`, `/dashboard`, `/files` (хранилища; `?path=` — папка), `/search`, `/tasks`,
`/account`, `/settings`, `/users`, `/users/:id` (admin), `/telegram` (root).

| Ручка бэкенда (`/api…`) | Зачем |
|---|---|
| `POST /auth/signin`, `/auth/refresh`, `/auth/logout` | вход, обновление cookie, выход |
| `GET /users/me`, `GET/PATCH/DELETE /account/settings` | текущий пользователь и его настройки |
| `GET /account`, `GET /health` | лимиты Telegram и каналов, состояние системы |
| `GET/POST /storages`, `PATCH/DELETE /storages/{id}`, `GET /storages/activity` | хранилища, лампы чтения/записи |
| `GET/POST/DELETE /folders` | листинг (курсор, сортировка), новая папка, удаление |
| `GET /files/search`, `/files/search/mimes`, `DELETE /files/{id}` | поиск, форматы, удаление файла |
| `GET /files/{id}/download`, `/files/{id}/thumb` | скачивание, миниатюра |
| `POST /uploads`, `/uploads/sessions` (+ `PUT/GET/DELETE /{id}`), `/uploads/batch` | загрузка файла, частями, по ссылкам |
| `POST /folders/archive`, `/folders/archive/selection`, `GET /tasks/{id}/archive` | архив папки или выбранного |
| `GET /tasks?ids=`, `/tasks/counts`, `POST /tasks/{id}/cancel\|retry\|priority` | задачи браузера |
| `GET/POST /users`, `/users/{id}/grants`, `/users/{id}/api-keys` | пользователи, доступы, ключи |
| `GET /telegram`, `POST /telegram/{session}/qr\|code\|sign-in\|password\|logout` | вход в три сессии Telegram |

Полный API — `../tcloud-backend/docs/`, типы ответов — `src/lib/types.ts`.

## Быстрый старт

Нужны только Docker и запущенный бэкенд: разработка идёт в контейнере `node:26-alpine` (`docker-compose.dev.yml`, исходники смонтированы, `node_modules` в именованном томе, `npm ci` при старте, если `package-lock.json` изменился). Своего `.env` нет.

```bash
(cd ../tcloud-backend && make dev-up-all)   # API на 127.0.0.1:8000
make dev           # http://localhost:5173 с HMR, /api → host.docker.internal:8000 (API_URL=... чтобы сменить)
make dev-logs      # логи Vite
make dev-down      # остановить
make lint          # oxlint
make test          # vitest (2 воркера)
make build         # tsc + сборка в dist/
make install       # npm ci в том
make npm ARGS="run test:cov"   # любая команда npm в том же контейнере

docker build -t tcloud-frontend .
docker run -p 8080:80 -e API_UPSTREAM=http://app:8000 tcloud-frontend
```

Готовый образ (публикует release-please после слияния его release PR, см. [docs](docs/README.md)):

```bash
docker run -p 8080:80 -e API_UPSTREAM=http://app:8000 ghcr.io/nikitkazxc/tcloud-frontend:latest
```

Вход — пользователем tcloud (root: `ROOT_LOGIN` / `ROOT_PASSWORD` из `../tcloud-backend/.env`). В проде перед nginx
нужен HTTPS (cookie `Secure`).

## Запуск на сервере

Без сборки: `make up` скачивает `ghcr.io/nikitkazxc/tcloud-frontend` и запускает контейнер `tcloud-frontend`
(`docker-compose.prod.yml`, настройки в `.env`, см. `.env.example`). Порядок запуска:

```bash
cd tcloud-backend && make up      # API как `app` в сети tcloud_default
cd tcloud-frontend && make up     # nginx с интерфейсом, создаёт сеть tcloud-edge
cd tcloud-nginx && make up        # HTTPS снаружи, подключается к tcloud-edge
```

`make update` скачивает новый образ и пересоздаёт контейнер, `make logs`, `make down`; `make build-local` вместо
скачивания собирает образ из `Dockerfile`. Подробнее: [docs](docs/README.md#running-on-a-server).

## Документация

[docs/](docs/README.md) (на английском): [архитектура, авторизация, nginx, i18n](docs/architecture.md) ·
[запросы, инвалидации, настройки](docs/data-flow.md) · [загрузки и задачи](docs/uploads-and-tasks.md) ·
[страницы и функции](docs/ui.md) · [темы и стиль](docs/theming.md)

```
src/lib/ логика и api · src/hooks/ запросы · src/components/ UI (ui/ — shadcn) · src/pages/ страницы · docker/ nginx
```
