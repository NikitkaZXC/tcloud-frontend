.PHONY: help up down logs update build-local dev dev-down dev-logs install lint test build npm

COMPOSE = docker compose -f docker-compose.prod.yml
DEV = docker compose -f docker-compose.dev.yml
RUN = $(DEV) run --rm --no-deps dev

help:
	@echo "up           pull the image and start tcloud-frontend"
	@echo "update       same as up: pull and recreate what changed"
	@echo "down         stop and remove the container"
	@echo "logs         follow the logs"
	@echo "build-local  build :local from the Dockerfile and run it"
	@echo "dev          Vite with HMR in Docker on 127.0.0.1:5173 (dev-logs, dev-down)"
	@echo "install      npm ci into the node_modules volume"
	@echo "lint         oxlint"
	@echo "test         vitest (2 workers)"
	@echo "build        tsc -b + vite build"
	@echo "npm          any npm command: make npm ARGS=\"run test:cov\""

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
