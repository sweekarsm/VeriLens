.PHONY: test lint build e2e dev-api dev-web docker-up calibrate

PYTHON := $(if $(wildcard .venv/Scripts/python.exe),.venv/Scripts/python.exe,$(if $(wildcard .venv/bin/python),.venv/bin/python,python))

test:
	$(PYTHON) -m pytest -v

lint:
	cd apps/web && npm run typecheck && npm run lint

build:
	cd apps/web && npm run build

e2e:
	E2E_MANAGED=1 $(PYTHON) scripts/run_e2e.py

dev-api:
	VERILENS_COMPUTE_PROFILE=lite $(PYTHON) -m uvicorn app.main:app --app-dir apps/api --reload --host 127.0.0.1 --port 8000

dev-web:
	cd apps/web && npm run dev

docker-up:
	docker compose up --build

calibrate:
	$(PYTHON) scripts/calibrate_ensemble.py --dataset $(DATASET)
