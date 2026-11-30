.PHONY: up down logs update build-local

COMPOSE = docker compose -f docker-compose.prod.yml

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
