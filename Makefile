.PHONY: up down logs update build-local dev dev-down dev-logs install lint test build npm

COMPOSE = docker compose -f docker-compose.prod.yml
DEV = docker compose -f docker-compose.dev.yml
RUN = $(DEV) run --rm --no-deps dev

up:
	$(COMPOSE) pull
	$(COMPOSE) up -d

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f

update: up

build-local:
	docker build -t ghcr.io/nikitkazxc/tcloud-frontend:local .
	FRONTEND_VERSION=local $(COMPOSE) up -d

dev:
	$(DEV) up -d

dev-down:
	$(DEV) down

dev-logs:
	$(DEV) logs -f

install:
	$(RUN) npm ci

lint:
	$(RUN) npm run lint

test:
	$(RUN) npm test -- --maxWorkers=2

build:
	$(RUN) npm run build

npm:
	$(RUN) npm $(ARGS)
