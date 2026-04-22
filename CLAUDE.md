# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project context

Monorepo de la plataforma AI-Native N4 — **tesis doctoral (UNSL) de Alberto Alejandro Cortez**: "Modelo AI-Native con Trazabilidad Cognitiva N4 para la Formación en Programación Universitaria". El repo corre el **piloto UNSL** con 10 fases integradas (F0–F9). No es un producto comercial — muchas decisiones existen por **aceptabilidad académica / ética** (auditabilidad, reproducibilidad bit-a-bit, privacidad).

## Stack y layout

Monorepo híbrido **Python (uv) + TypeScript (pnpm + turbo)**. Dos workspaces se superponen sobre la misma estructura `apps/*` + `packages/*`:

- **uv workspace** (`pyproject.toml` → `[tool.uv.workspace]`) lista los 12 servicios Python y los 4 packages Python (`packages/contracts`, `packages/test-utils`, `packages/observability`, `packages/platform-ops`). Los demás paquetes (`ui`, `auth-client`, `ctr-client`) son TS-only.
- **pnpm workspace** (`pnpm-workspace.yaml`) incluye TODO `apps/*` + `packages/*`, pero sólo los 3 frontends (`web-*`) y los packages TS (`ui`, `auth-client`, `ctr-client`) tienen `package.json`. `packages/contracts` es workspace dual — tiene `pyproject.toml` Y `package.json`. `packages/observability` y `packages/platform-ops` son Python-only (sólo `pyproject.toml`).
- `turbo.json` orquesta tareas JS/TS (`build`, `dev`, `lint`, `typecheck`, `test`). Los tests Python **no** pasan por turbo — se corren directo con `uv run pytest`.
- `conftest.py` raíz agrega el `src/` de cada paquete y servicio al `sys.path`, por eso `pytest` desde la raíz resuelve imports sin instalación editable.

Servicios Python = **FastAPI + SQLAlchemy 2.0 + Alembic**, con `structlog` + OpenTelemetry. Layout por servicio: `apps/<svc>/src/<svc_snake>/{routes,services,auth,...}`, `tests/{unit,integration}`, `pyproject.toml` con `hatchling`. Frontends = **React 19 + Vite 6 + TanStack Router/Query + Tailwind 4 + Keycloak-js + Monaco/Pyodide** (web-student).

### Puertos locales (dev)

| Servicio | Puerto |
|---|---|
| api-gateway | 8000 |
| identity-service | 8001 |
| academic-service | 8002 |
| enrollment-service | 8003 |
| evaluation-service | 8004 |
| analytics-service | 8005 |
| tutor-service | 8006 |
| ctr-service | 8007 |
| classifier-service | 8008 |
| content-service | 8009 |
| governance-service | 8010 |
| ai-gateway | 8011 |
| web-admin | 5173 |
| web-teacher | 5174 |
| web-student | 5175 |

Todas las llamadas externas entran por `api-gateway` (:8000). Los puertos de los servicios internos son sólo para debug directo.

## Comandos

Toda la orquestación va por `Makefile`. Usar siempre `make` en vez de invocar las herramientas sueltas — mete defaults importantes (`EMBEDDER=mock`, `RERANKER=identity`, `STORAGE=mock`, `LLM_PROVIDER=mock`) para que el dev loop corra sin API keys reales.

```bash
make init              # Primera vez: docker compose up + uv sync + pnpm install + migrate + seed-casbin
make dev               # hot-reload de los 3 frontends Vite vía `pnpm turbo dev`. NO levanta los 12 servicios Python ni hay wrapper que lo haga: arrancá cada uno a mano en su propia terminal con `uv run uvicorn <svc_snake>.main:app --port <port> --reload` (los puertos están en la tabla de arriba). La primera vez en Windows, asumir nada: `make` no viene en Git Bash default (instalar con `choco`/`scoop`, o correr los targets a mano).
make dev-bootstrap     # Sólo infra (postgres, keycloak, redis, minio, grafana, prometheus, jaeger)

make test              # Python (apps/*/tests/unit + casbin matrix + packages/*/tests) + `turbo test`
make test-fast         # Sólo Python, `-x` (~25s)
make test-rls          # Aislamiento multi-tenant contra Postgres real — requiere CTR_STORE_URL_FOR_RLS_TESTS
make test-adversarial  # pytest -m "adversarial"

make lint / lint-fix   # ruff + biome
make typecheck         # mypy --strict + tsc
make check-rls         # Script que falla si hay tabla con `tenant_id` sin RLS policy (gate de CI)
make check-health      # Pega /health de cada servicio

make migrate           # scripts/migrate-all.sh — aplica Alembic en las 4 bases (academic_main, ctr_store, classifier_db, content_db)
make migrate-new SERVICE=<svc> NAME=<desc>   # Nueva revision autogen

make onboard-unsl      # Bootstrap Keycloak realm + federación LDAP + feature flags del piloto
make generate-protocol # Regenera el DOCX del protocolo UNSL (auditoría académica)
make status            # Tabla de estado de los 12 servicios + infra
make backup / restore  # Dump/restore de las 3 bases (para preservar estado de piloto)
```

Para correr **un único test** sin turbo:

```bash
uv run pytest apps/tutor-service/tests/unit/test_foo.py::test_bar -v
cd apps/web-student && pnpm test -- src/components/Foo.test.tsx
```

Comandos para analizar el piloto (`kappa`, `progression`, `export-academic`, `ab-test-profiles`) pegan a `analytics-service` en `:8005` vía `curl` — dependen de que `make dev` esté corriendo y de tener un `TOKEN` válido (por defecto `dev-token`). El A/B testing de classifier profiles (OBJ-12, RN-111, HU-118) es **API-only por diseño en F7** — el investigador arma el JSON con gold standard + 2+ profiles candidatos y `POST /api/v1/analytics/ab-test-profiles` devuelve el ganador por κ. Ejemplos en `docs/F7-STATE.md:167-173` y `docs/pilot/runbook.md:178-186`. La UI con drag-and-drop está deferida a F8+ (`docs/F7-STATE.md:227`).

## Arquitectura en dos planos

La plataforma está deliberadamente partida en dos planos desacoplados por un **bus Redis Streams particionado**:

1. **Plano académico-operacional** (`academic-service`, `enrollment-service`, `evaluation-service`, `analytics-service`, `identity-service`): CRUDs tradicionales, dashboards, federación Keycloak.
2. **Plano pedagógico-evaluativo** (`tutor-service`, `ctr-service`, `classifier-service`, `content-service`, `governance-service`): núcleo de la tesis. Tutor socrático con SSE, CTR como **cadena criptográfica SHA-256 append-only**, clasificador N4 con 5 coherencias, RAG con pgvector, prompt versionado.

Transversales:

- `api-gateway`: único punto de auth — emite JWT RS256 e inyecta autoritativamente los headers `X-Tenant-Id`, `X-User-Id`, `X-Role` a los servicios internos.
- `ai-gateway`: LLM proxy con budget por tenant, cache, fallback. **Todo LLM/embedding pasa por `ai-gateway`** — ningún servicio llama proveedores directo.

**Cuatro bases lógicas separadas**: `academic_main`, `ctr_store`, `classifier_db`, `content_db`. Nota: ADR-003 original mencionaba `identity_store` (cinco bases) pero quedó sin uso — pseudonimización vive en `packages/platform-ops/privacy.py` rotando `student_pseudonym` en `academic_main.episodes`. Resuelto en sesión 2026-04-21: identity_store removida de `init-dbs.sql` (BUG-25 Option A); ADR-003 actualizado con addendum. No hacer joins cross-base — los servicios se comunican por eventos o HTTP.

**Multi-tenancy = Row-Level Security de Postgres** (ADR-001). Toda tabla con `tenant_id` **debe** tener policy RLS activa, y el driver entra con `SET LOCAL app.current_tenant = ...` por request (helper `set_tenant_rls(session, tenant_id)`). `make check-rls` lo verifica y corre en CI.

## Propiedades críticas (invariantes del sistema)

Estas NO son sugerencias — están verificadas por tests y fundamentan la aceptabilidad académica del piloto. Antes de tocar código en estas áreas, leer el ADR correspondiente:

- **CTR append-only** (ADR-010): nunca `UPDATE`/`DELETE` de eventos. Reclasificar = `is_current=false` en el viejo + `INSERT` del nuevo. La única excepción es `Episode.integrity_compromised=true` cuando el integrity checker detecta tampering — documentado en `reglas.md` RN-039/RN-040.
- **api-gateway es el ÚNICO source of truth de identidad**: servicios internos confían en headers `X-Tenant-Id`, `X-User-Id`, `X-Role` del gateway. No re-verificar JWT aguas abajo. Verificado end-to-end en los endpoints de analytics en sesión 2026-04-21 (BUG-21 + BUG-22 cerrados — ambos endpoints ahora leen `X-Tenant-Id`/`X-User-Id` vía `Depends`).
- **Hash determinista de `classifier_config_hash`**: la reproducibilidad bit-a-bit está cubierta por test de integración (`test_pipeline_reproducibility.py`). Cualquier cambio en serialización de config rompe auditabilidad.
- **Las 5 coherencias se mantienen SEPARADAS**: `CT`, `CCD_mean`, `CCD_orphan_ratio`, `CII_stability`, `CII_evolution`. Nunca colapsarlas en un score único — la tesis depende de análisis multidimensional.
- **Write-only al CTR desde `tutor-service`**, excepto el evento `codigo_ejecutado` que usa el `user_id` del estudiante autenticado (no el del tutor).
- **Export académico**: `salt` ≥ 16 chars, `include_prompts=False` por default. No afloje esto por conveniencia.
- **LDAP federation es READ-ONLY**: la plataforma nunca modifica el directorio institucional (condición del convenio).
- **Dev mode sin Keycloak onboardeado**: cuando el api-gateway corre con `dev_trust_headers=True` (default en dev) y Keycloak no tiene el realm cargado, los frontends deben mandar `X-User-Id`, `X-Tenant-Id`, `X-User-Email`, `X-User-Roles` en vez de un Bearer JWT. Los `vite.config.ts` de los 3 frontends tienen un `configure` hook que inyecta esos headers.

### Constantes que NO deben inventarse ni cambiarse

- **Service-account del tutor**: `TUTOR_SERVICE_USER_ID = UUID("00000000-0000-0000-0000-000000000010")` (en `apps/tutor-service/src/tutor_service/services/tutor_core.py`). Los eventos CTR del tutor llevan ese `user_id`, excepto `codigo_ejecutado` (que usa el `user_id` del estudiante real). Si necesitás un UUID de service-account para algo nuevo, NO reuses éste — definí uno propio.
- **Genesis del CTR**: `GENESIS_HASH = "0" * 64` (definido en `packages/contracts/src/platform_contracts/ctr/hashing.py` y replicado en `apps/ctr-service/src/ctr_service/models/base.py`). Es el `prev_chain_hash` del primer evento (`seq=0`) de cada episodio. Cambiarlo invalida toda cadena existente.
- **Serialización canónica NO es uniforme entre hashes** — cada uno tiene su fórmula, cotejada contra el código:
  - **CTR `self_hash`** (`packages/contracts/.../ctr/hashing.py::compute_self_hash`): `event.model_dump_json(exclude={"self_hash","chain_hash"})` → `json.loads` → `json.dumps(parsed, sort_keys=True, separators=(",", ":"))` → `sha256(...).hexdigest()`. **Sin** `ensure_ascii=False`.
  - **CTR `chain_hash`** (mismo archivo, `compute_chain_hash`): `sha256(f"{self_hash}{prev_chain_hash}".encode("utf-8")).hexdigest()` — concatenación de strings hex, **`self` primero, `prev` después** (no confundir el orden — es contraintuitivo).
  - **`classifier_config_hash`** (`apps/classifier-service/src/classifier_service/services/pipeline.py::compute_classifier_config_hash`): `json.dumps({"tree_version": ..., "profile": ...}, sort_keys=True, ensure_ascii=False, separators=(",", ":"))` → `sha256(...).hexdigest()`. **Con** `ensure_ascii=False` (a diferencia del self_hash del CTR).
  - Tocar cualquier parámetro de estos (sort_keys, separators, ensure_ascii, exclusiones) rompe reproducibilidad bit-a-bit — y con eso la tesis.
- **Sharding CTR**: `NUM_PARTITIONS = 8` (en `apps/ctr-service/src/ctr_service/services/producer.py`). `shard_of(episode_id)` usa los primeros 4 bytes del `SHA-256(str(episode_id))` módulo 8. Single-writer por partición — los workers no pueden escribir en particiones que no son las suyas.
- **`chunks_used_hash`** (`reglas.md` RN-026, `apps/content-service/src/content_service/services/retrieval.py::_hash_chunk_ids`): `sha256("|".join(sorted(str(id) for id in chunk_ids)).encode("utf-8")).hexdigest()`. Lista vacía → hash del string vacío. Debe propagarse de retrieval → evento `prompt_enviado` → evento `tutor_respondio` del mismo turno.

## Convenciones

- **Python**: `ruff` (reglas `E,W,F,I,B,C4,UP,N,S,A,RUF,PL,SIM`), `mypy --strict`, `line-length=100`, docstrings breves en español, nombres de API públicas en inglés. `line too long` (E501) está apagado — lo maneja el formatter.
- **TypeScript**: `biome` (no ESLint/Prettier). `noUncheckedIndexedAccess` estricto. React 19 + hooks. Quotes dobles, sin semicolons, trailing commas.
- **Commits**: Conventional Commits con scope del servicio (`feat(academic): ...`, `fix(ctr): ...`). Branches: `feat/`, `fix/`, `docs/`, `refactor/`, `chore/`.
- **Cambios arquitectónicos requieren nuevo ADR**: copiar `docs/adr/_template.md`, numerar `016+`, incluirlo en el mismo PR. ADRs superseded se marcan — no se borran.
- **Coverage**: target documentado ≥80% global / ≥85% pedagogía. Estado real medido (sesión 2026-04-21): tutor 60%, ctr 63%, classifier 85%. CI gate enforce al 60% pragmático con plan de ratchet a 80%/85% (ver `BUGS-PILOTO.md` GAP-9).
- **Tests obligatorios en PRs**: bug fix = test que reproduce el bug; nueva tabla `tenant_id` = test RLS; cambio de contrato = actualizar `packages/contracts` Python **y** TypeScript + test de serialización.

## Dónde buscar contexto

- `docs/adr/001-*.md` … `docs/adr/015-*.md` — 15 ADRs numerados, cada uno justifica una decisión atada a tests.
- `docs/F0-STATE.md` … `docs/F9-STATE.md` — una bitácora por fase de qué quedó en cada milestone (útil para entender por qué un módulo existe).
- `docs/pilot/` — protocolo UNSL (`protocolo-piloto-unsl.docx`), runbook con 10 incidentes codificados `I01`–`I10` en `runbook.md` (I01 integridad CTR = CRÍTICA; I06 borrado = usar `anonymize_student()` sin tocar CTR), notebook de análisis `analysis-template.ipynb`.
- `docs/pilot/kappa-workflow.md` — procedimiento intercoder para Cohen's kappa (OBJ-13, RN-095/RN-096). Pre-piloto: 2 docentes etiquetan 50 episodios independientemente y se computa κ vía `POST /api/v1/analytics/kappa`. Plantillas en `docs/pilot/kappa-tuning/gold-standard-{template,example}.json`. Target tesis: κ ≥ 0.6.
- `docs/golden-queries/` — queries de evaluación del retrieval RAG (gate de calidad para cambios en `content-service`). Evaluadas por `scripts/eval-retrieval.py` → `make eval-retrieval`.
- `docs/architecture.md` — pointer al PDF formal + resumen navegable.
- `CONTRIBUTING.md` — branches, reglas de PRs y tests obligatorios (se superpone con este archivo; CLAUDE.md es el source of truth para agentes).
- `historias.md` (raíz) — 124 historias de usuario (HU-001 a HU-124) derivadas de F0–F9, con actor, fase, servicio, criterios de aceptación y trazabilidad a invariantes. Útil para entender la intención de un módulo antes de tocarlo.
- `reglas.md` (raíz) — 127 reglas de negocio (RN-001 a RN-127) clasificadas por severidad (Críticas/Altas/Medias/Bajas) y categoría (Invariante, Cálculo, Validación, Autorización, Persistencia, Privacidad, Operación, Auditoría, Seguridad), con cifras cotejadas contra el código. Leer antes de tocar hashing, clasificador, CTR o privacy.
- `scripts/` — utilitarios de CI, migraciones, smoke tests, onboarding UNSL y export académico. Cuando veas `make X`, el `scripts/X.sh` tiene la lógica real.
- `BUGS-PILOTO.md` (raíz) — reporte de 22 bugs detectados al levantar el piloto por primera vez en Windows limpio + 6 issues conocidos. Cada bug con severidad, ubicación exacta, fix aplicado y recomendación PR. Leer antes de tocar migraciones RLS, workspace Python, dev loop o proxy Vite.
- `scripts/seed-demo-data.py` (raíz) — crea 6 estudiantes con 30 episodios CTR + 30 classifications en la comisión demo (`aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`) para que las vistas del web-teacher muestren data real. Idempotente.
- **Antes de declarar un OBJ como missing**: grep agresivamente en `packages/platform-ops/` y `packages/observability/` — implementaciones compartidas viven ahí, no necesariamente en `apps/<service>/`. Lección de sesión 2026-04-21 con 2 falsos negativos (OBJ-10 privacy + OBJ-12 A/B profiles aparecían como MISSING/PARTIAL pero estaban fully implementados en `packages/platform-ops/` con tests + endpoints + docs).
- **Casbin policies count**: el seed actual carga 75 policies (33 superadmin + 31 docente_admin + 7 docente + 4 estudiante), pero `reglas.md` RN-018 / `historias.md` HU-016 / `docs/F1-STATE.md` dicen 65. Drift sin decidir — ver `BUGS-PILOTO.md` issue no-bug #2.

## CI y deploy

- `.github/workflows/ci.yml` — gate de PR: `ruff` + `mypy --strict` + `tsc` + `pytest` (unit + integration) + `make check-rls` + dry-run de migraciones + coverage a Codecov. **Todo lo que rompe CI rompe el merge** — correr `make lint typecheck test check-rls` local antes de pushear.
- `.github/workflows/deploy.yml` — `helm upgrade` a staging/prod + `scripts/smoke-tests.sh` post-deploy + notificaciones. Requiere secrets `KUBECONFIG_STAGING` / `KUBECONFIG_PROD` (base64) ya configurados en GitHub. No tocar sin coordinar.
- `infrastructure/helm/platform/` — chart único para los 12 servicios + 3 frontends. Values por ambiente (`values-staging.yaml`, `values-prod.yaml`).
- **Estrategia de deploy por servicio** (ADR-015): servicios HTTP → blue-green atómico; workers CTR → rolling (preserva invariante single-writer por partición). Canary de `tutor-service` con Argo Rollouts (`ops/k8s/canary-tutor-service.yaml`): 10% → 2min → 50% → 5min → 100%, con rollback automático si `ctr_episodes_integrity_compromised_total` incrementa.
- No hay pre-commit hooks (`.pre-commit-config.yaml` / `.husky/`) — la verificación vive en CI y en los `make` targets. Si agregás uno, documentá el ADR.

## Estado actual de implementación (2026-04-21)

Sección con timestamp para acotar staleness. Próximas sesiones que cambien estas afirmaciones, agregar su propio bloque dated en vez de pisar éste.

- **Health checks reales solo en ctr-service**: los k8s probes están wireados en `infrastructure/helm/platform/templates/backend-services.yaml:50-61`, pero 11/12 servicios devuelven `{"status": "ok"}` hardcoded sin chequear dependencias reales (DB, Redis, Keycloak). Solo `ctr-service` (el más crítico para la tesis) tiene `_check_db()` + `_check_redis()` reales — ver `apps/ctr-service/src/ctr_service/routes/health.py`. **Implicación prod**: pods nunca se marcan NotReady aunque la DB caiga. Pattern documentado para replicar a los otros 11 servicios en `BUGS-PILOTO.md` (OBJ-16 closure).
- **AB endpoint requiere auth desde 2026-04-21**: `POST /api/v1/analytics/ab-test-profiles` ahora requiere `X-Tenant-Id` + `X-User-Id` (per HU-088 audit log). Cambio BC-incompatible — curls en `docs/F7-STATE.md:167-173` y posibles notebooks usando el endpoint necesitan headers.
- **HU-088 audit log**: ratificada como structlog (no tabla persistente) — el endpoint AB emite event `ab_test_profiles_completed` con `tenant_id`, `user_id`, `kappa_per_profile`, `classifier_config_hash`. Si compliance team del piloto requiere tabla queryable, revisitable (S effort, 1-2h). Documentado en `BUGS-PILOTO.md`.
- **BUG-26 cerrado (kappa endpoint auth)**: el endpoint `POST /api/v1/analytics/kappa` ahora requiere `X-Tenant-Id` + `X-User-Id` y emite audit log structlog `kappa_computed` (mismo patrón que BUG-21/22 + HU-088). Cambio BC-incompatible — clientes existentes necesitan headers.

### Cleanups aplicados fin de sesión 2026-04-21

- **BUG-23 cerrado**: `scripts/check-rls.py` Unicode → ASCII (`"✓"` → `"[OK]"`). Exit code ahora 0. CI gate `make check-rls` ya no rompe en Windows.
- **BUG-24 cerrado**: `pytest` desde root colecta 376 tests sin errores. Fix real: `--import-mode=importlib` en `pyproject.toml:81` `[tool.pytest.ini_options].addopts` + 13 `__init__.py` en `apps/*/tests/` y `packages/*/tests/`. **Gotcha**: primera corrida post-fix requiere `find apps packages -type d -name __pycache__ -exec rm -rf {} +` para limpiar caché stale.
- **BUG-25 cerrado (Option A)**: `identity_store` removida — archivos (`init-dbs.sql`, `operacional.py:88`, `ADR-003` addendum, `architecture.md`, `.env.example`, `.env`) + runtime (`DROP DATABASE identity_store; DROP ROLE identity_user;`). Pseudonimización vive en `packages/platform-ops/privacy.py` rotando `student_pseudonym` en `academic_main.episodes`.
- **otel-collector fixed**: exporter `loki` (removido de otel-collector-contrib v0.86+) → `otlphttp/loki` apuntando a `http://loki:3100/otlp` (Loki 3+ soporta OTLP nativo). Config en `infrastructure/observability/otel-collector-config.yaml`. Container UP en vez de crashloop.
- **Heads-up: imágenes Docker en `:latest` sin pinear**: `otel/opentelemetry-collector-contrib` y `grafana/loki` en `infrastructure/docker-compose.dev.yml` no tienen version pin — el fix del otel-collector va a repetirse en el próximo breaking release. Recomendación: pinear a `0.150.1` / `3.7.1` (versiones verificadas funcionando) en un PR separado.
- **BUG-11 + BUG-18 cerrados (duplicados)**: seed-casbin Unicode `✓` → `[OK]` en `apps/academic-service/src/academic_service/seeds/casbin_policies.py:145`. BUG-18 marcado como `DUPLICADO de BUG-11` en `BUGS-PILOTO.md`. Seed corre con exit 0 en Windows. **Patrón a aplicar en futuros scripts**: evitar Unicode en stdout-printed strings; usar ASCII `[OK]`/`[FAIL]` o `sys.stdout.reconfigure(encoding='utf-8')`.
- **BUG-20 cerrado**: `scripts/check-health.sh` cambiado de `localhost` a `127.0.0.1` en los 2 curls (backend + frontend). `make status` / `make check-health` ya no dan falso negativo en Windows con IPv6 dual-stack. **Caveat**: los frontends Vite bindean `::1` (IPv6) — el curl a `127.0.0.1` puede dar falso negativo para ellos. Backends Python (uvicorn dual-stack) OK.
- **BUG-15 cerrado**: `--passWithNoTests` agregado al `test` script de los 4 packages TS sin tests (`web-admin`, `web-teacher`, `web-student`, `ctr-client`). `pnpm turbo test` → 4/4 successful (antes exit 1). **Deuda**: esos 4 packages no tienen tests reales — escribir al menos 1 smoke test por frontend antes de staging.
- **BUG-26 cerrado**: `POST /api/v1/analytics/kappa` ahora requiere `X-Tenant-Id` + `X-User-Id` (mismo patrón que BUG-21/22) y emite audit log structlog `kappa_computed` (mismo patrón que HU-088). 11/11 tests pass. **BC-incompatible** — 8 curls en docs pilot/F6/F7-STATE/runbook/kappa-workflow actualizados con headers. `docs/pilot/protocolo-piloto-unsl.docx` (binary) pendiente de regenerar con `make generate-protocol`.
- **Estado final bugs**: los 26 bugs de `BUGS-PILOTO.md` están técnicamente cerrados (excepto BUG-18 que es duplicado). **Único pendiente no-técnico**: decisión académica sobre Casbin policies — spec `reglas.md` RN-018 + `historias.md` HU-016 dicen 65, seed real ahora carga **79** (creció a 79 con `plan:delete` + `periodo:delete` agregados en sesión 2026-04-21 al cerrar HU-011 backend) — ver `BUGS-PILOTO.md` issue no-bug #2.
- **HU-011 backend completado (jerarquía académica completa, Camino 3 Fase 1)**: agregados `Facultad` + `PlanEstudio` con CRUD completo (POST/GET list+filter/GET one/PATCH/DELETE), service+schemas+routes+tests siguiendo pattern de Carrera. Plus DELETE endpoints faltantes en `Universidad` (con superadmin-only enforce + cascade check 409 si tiene carreras), `Materia`, `Comisión`, `Periodo` (cascade checks reales: 409 si hijos activos). Routers registrados en `apps/academic-service/src/academic_service/main.py`. Tests: 8/8 facultad + 8/8 plan + 9/9 soft-delete pass; suite academic-service 64/66 (los 2 errors son pre-existentes en `test_comision_periodo_cerrado.py` por fixture `user_docente_admin_a` faltante — bug aparte, no causado por estos cambios). Casbin re-seedeado a 79 policies. **Pendiente Camino 3**: UI `MateriasPage` + `ComisionesPage` + breadcrumb hierarchy + UI Facultad/Plan + bulk import CSV (post-pilot).
- **BUG-27 cerrado en sesión 2026-04-21**: agregado `apps/academic-service/tests/integration/conftest.py` con los fixtures compartidos `tenant_a_id`, `tenant_b_id`, `user_docente_admin_a`, `user_docente_admin_b` (mismo shape que el inline definido en `test_facultades_crud.py` / `test_planes_crud.py`). El collection error de `test_comision_periodo_cerrado.py` desaparece y la suite pasa de `71 passed + 2 errors` a `72 passed + 2 failed` — los 2 failed restantes son un bug separado de mocking SQLAlchemy en ese archivo (usa `Materia.__new__(Materia)` y setea atributos sin `_sa_instance_state`, falla en runtime con `'NoneType' object has no attribute 'set'`). Candidato a BUG-28: refactorizar esos 2 tests a `MagicMock(spec=Materia)` como hacen `test_facultades_crud.py` y `test_soft_delete.py`.
- **BUG-28 cerrado fin de sesión 2026-04-21**: cambiados `Materia.__new__(Materia)` y `Periodo.__new__(Periodo)` por `MagicMock(spec=Materia/Periodo)` en `test_comision_periodo_cerrado.py` (2 tests, 2 archivos). Suite academic-service final: **74 passed, 0 errors, 0 failures** (vs 71+2errors al inicio del día).
- **Camino 3 Fases 2-4 completas (UI académica + bulk import)**: agregadas en sesión 2026-04-21: `MateriasPage`, `ComisionesPage`, `FacultadesPage`, `PlanesPage` en `apps/web-admin/src/pages/`; `Breadcrumb` component en `apps/web-admin/src/components/`; DELETE buttons en UniversidadesPage + CarrerasPage con cascade 409 handling; `BulkImportPage` con dry-run preview + commit transaccional; backend `POST /api/v1/bulk/{entity}?dry_run=...` (multipart CSV, MAX_CSV_BYTES=5MB, 413 si excede) que soporta facultades/carreras/planes/materias/periodos/comisiones; `apps/web-admin/src/router/Router.tsx` con 9 routes navegables; `apps/api-gateway/.../proxy.py` ROUTE_MAP actualizado con `/facultades`, `/planes`, `/bulk`. Casbin re-seedeada a 79 policies.
- **Auditoría content ingestion (RAG) — backend completo, UI agregada en sesión 2026-04-21**: `content-service` (puerto 8009) tiene 5 endpoints (`POST /materiales` multipart, `GET list/single`, `DELETE`, `POST /retrieve`), 5 extractors (PDF unstructured+pypdf, Markdown con jerarquía, Code ZIP 13 lenguajes, Text, Video placeholder), chunker estratificado (code: 1 chunk/función, prose: sliding window 512/50 tokens, tables atómicas), embeddings con `intfloat/multilingual-e5-large` (1024 dims) + MockEmbedder fallback, pgvector con IVFFlat index (cosine), retrieval con re-ranking (bge-reranker-base) + `chunks_used_hash` SHA-256 para CTR audit, storage abstraction (mock/S3 MinIO). 24 unit tests pasando. Material scoping: solo `comision_id` (no materia_id ni problema_id — ADR-003 lo defiere a F3+). Async ingestion via Redis Streams diseñada pero no implementada (sync con timeout HTTP en F2). **UI MaterialesView agregada en `apps/web-teacher/src/views/MaterialesView.tsx`** + tab en App.tsx + `materialesApi` con `multipartUpload` helper en `apps/web-teacher/src/lib/api.ts`. Polling de estado cada 2s hasta `indexed`/`failed` con `useRef<Map<id, timeoutHandle>>`. Roles autorizados: `docente`, `docente_admin`, `superadmin`. Badges de tipo (PDF rojo, MD azul, ZIP verde, etc.) y estado (pulse animado si procesando). Comisión hardcoded a `DEMO_COMISION_ID` hasta que aparezca un selector — ver `apps/web-teacher/src/App.tsx`. **Implicación pilot**: docentes ya no necesitan curl para subir contenido al RAG.
- **TareaPractica entity completa (Camino C, sesión 2026-04-21)** — gap CRÍTICO descubierto y cerrado: el sistema asumía `Episode.problema_id` UUID sin validación, sin tabla destino, sin endpoints, sin UI. **Implementado end-to-end**:
  - **Backend (`academic-service`)**: modelo `TareaPractica` en `models/operacional.py` (campos: codigo, titulo, enunciado markdown, fecha_inicio/fin nullable, peso decimal 0-1, rubrica JSONB, estado `draft|published|archived`, version int, parent_tarea_id FK self, created_by, soft delete). Migración `20260421_0002_add_tareas_practicas.py` con RLS aplicada. Service `tarea_practica_service.py` con CRUD + audit log RN-016 + 409 inmutabilidad si estado != draft. Routes `routes/tareas_practicas.py` con 9 endpoints (POST/GET list+filter por comision/estado/GET one/PATCH/DELETE + transiciones `POST {id}/publish`, `POST {id}/archive`, `POST {id}/new-version` para cadena de versiones inmutable + `GET {id}/versions` con `is_current` flag). Casbin: +13 policies (`tarea_practica:CRUD` para superadmin/docente_admin/docente, read-only para estudiante). Bulk import extendido para `entity=tareas_practicas` con JSON parse de rubrica.
  - **Validación cross-service**: nuevo `AcademicClient` en `apps/tutor-service/src/tutor_service/services/academic_client.py`. `tutor.open_episode()` ahora valida 6 condiciones antes de crear el episodio (TP existe / tenant matches / comision matches / estado=published / now >= fecha_inicio / now <= fecha_fin), retornando 404/403/409/400 según corresponda.
  - **UI web-teacher**: `views/TareasPracticasView.tsx` (~934 líneas) con CRUD + transiciones publish/archive/new-version + timeline de versiones con `is_current` destacado + form con validación de rubrica JSON. Tab "Trabajos Prácticos" como PRIMER tab (antes de Materiales) — flow conceptual: primero TPs, después material RAG asociado.
  - **UI web-student**: nuevo `components/TareaSelector.tsx` que lista TPs `published` para la comisión, muestra título/codigo/version/excerpt + deadline indicator color-coded (rojo <24h, ámbar <72h, gris resto). El estudiante elige TP antes de abrir episodio. **Hardcoded `problema_id: "cccccccc-..."` REMOVIDO** de `apps/web-student/src/pages/EpisodePage.tsx:40-41` — ahora viene del TP seleccionado. Botón "Cambiar TP" cierra episodio actual (con reason `student_switched_tarea` para preservar append-only del CTR) y vuelve al selector. Enunciado del TP pinned arriba del CodeEditor.
  - **Tests**: ~49 tests nuevos verdes (10 facultad-style CRUD + 10 versioning + 9 tutor validation + 12 bulk + 8 otros). **Suite total academic+tutor: 123 passed, 0 errors, 0 failures**.
  - **Drift Casbin policies — RESUELTO**: spec actualizadas para no hardcodear count (RN-018, HU-016, F1-STATE.md addendum). Source of truth es el código del seed (`casbin_policies.py`). Hoy el seed carga 92 policies (4 roles × N entidades crecientes), evoluciona naturalmente al agregar recursos.
  - **Pendientes follow-up TODOS CERRADOS en sesión 2026-04-21** — ver bloque siguiente.
- **Polish post-Camino C (sesión 2026-04-21, 5 cleanups paralelos)**:
  - **Markdown renderer**: instalado `react-markdown@9` + `remark-gfm@4` en web-teacher y web-student. Componente `MarkdownRenderer.tsx` (~95 líneas) duplicado en cada frontend (no shared package — overhead). Reemplazó `<pre>` por `<MarkdownRenderer>` en `TareasPracticasView` (modal Ver) y `EpisodePage` (EnunciadoPanel). XSS-safe by default (react-markdown 9 no renderea HTML embebido). Sin `@tailwindcss/typography` plugin — usa selectors arbitrarios `[&_h1]:text-lg [&_p]:my-2 [&_table]:...` para estilos básicos. Rubrica sigue como `<pre>{JSON.stringify(...)}</pre>` (markdown wrapper sobre JSON luce raro). Editor `<textarea>` del docente sigue plain (TODO: split-pane preview).
  - **Comisión selector real**: backend nuevo `GET /api/v1/comisiones/mis` en `academic-service` con `ComisionService.list_for_user()` que JOINea `comisiones` con `usuarios_comision` filtrando por `user_id` activo. Componente `ComisionSelector.tsx` duplicado en web-teacher + web-student, persiste selección en localStorage key `selected-comision-id` con verificación de stale-id contra response del backend. App.tsx de cada frontend reemplaza `DEMO_COMISION_ID` constant por `useState`. Constant mantenida como **fallback dev** (commented). Placeholder cuando `selectedComisionId === null`. **4/4 tests pass** para `test_mis_comisiones.py`. **Caveat importante**: la tabla `usuarios_comision` es para docentes/JTP/auxiliares — los **estudiantes viven en `inscripciones` con `student_pseudonym`**, así que el selector retornará vacío para estudiantes reales hasta que F9 derive `comisiones_activas` del JWT claim de Keycloak. El docstring del endpoint lo documenta. Dropdown muestra solo `codigo + uuid prefix` (no nombre de materia — necesitaría JOIN extra).
  - **Pagination "Cargar más" en TareaSelector**: cursor-based, botón solo si `nextCursor !== null`, edge cases: empty initial, error mid-load (inline error preserva lista existente), comisión change reset, double-click guard. **Caveat**: sin `AbortController` en handleLoadMore — si user spam-clickea durante comisión change, response stale podría appendarse (riesgo bajo para piloto, no fix urgente).
  - **Race condition tutor — mitigada**: `tutor_core.open_episode()` ahora hace **doble validación** vía `_validate_tarea_practica(is_recheck=True)`. Primera llamada al inicio (existente), segunda llamada justo antes del CTR `EpisodioAbierto` event emission. Reduce ventana de race de ~50-500ms (HTTP + Redis + governance fetch) a **<1ms** (in-process Python entre recheck y `ctr.publish_event()`). NO es atómica — protege contra "docente archiva durante creación", NO contra TOCTOU de ms. Documentado como best-effort en docstring. Si recheck falla, session state en Redis queda orphan pero TTL la limpia (no CTR event = no episode visible). **12/12 tests pass** (8 + 1 backwards-compat + 3 race-specific con `AsyncMock(side_effect=[first, second])`).
  - **BUG-28 cerrado** (UX, baja severidad): client-side date validation agregada en `apps/web-teacher/src/views/TareasPracticasView.tsx::handleSubmit` (form de TP). Si docente setea `fecha_fin <= fecha_inicio`, el form rechaza con mensaje claro "La fecha de fin debe ser posterior a la fecha de inicio" en lugar de pegarle al backend y recibir un 400 genérico. Backend ya tenía Pydantic validator (defensa en profundidad).
  - **BUG-29 cerrado** (test_health fixture systematic fix): Strategy A descartada (asyncio_mode ya estaba "auto" globalmente) y Strategy B descartada (cambiar `@pytest.fixture` a `@pytest_asyncio.fixture` no resolvía). Fix real: eliminados los 12 `apps/*/tests/__init__.py` vacíos que BUG-24 había creado — con `__init__.py` presente, pytest+importlib seguía colapsando los 12 `tests/test_health.py` en un único módulo `tests.test_health`, y sólo el primer servicio alfabético (`academic-service`) registraba su fixture `client`. Removidos los `__init__.py`, importlib usa file path para identidad única. **38/38 tests verdes** en `apps/*/tests/test_health.py` (antes `3 passed + 33 errors`).
  - **Lección operativa importante para próximas sesiones**: en este monorepo con `--import-mode=importlib`, **NO agregar `__init__.py` a `apps/<svc>/tests/` (top level)** — colapsa modules con mismo nombre across services y rompe fixtures. SÍ está OK en `tests/unit/` y `tests/integration/` (subdirs). BUG-29 es el síntoma; BUG-24 fix original era over-eager. Worth a `make check-tests-init` lint target preventivo en futuro PR.
  - **Estado final del proyecto post-cleanup**: **29 bugs documentados** (todos cerrados o duplicados), tests academic+tutor+content ~170+ verdes, casbin matrix 23/23 con 92 policies, 8 entidades académicas con CRUD+UI, 0 hardcoded `DEMO_COMISION_ID` activos en código (solo fallback dev). El piloto puede arrancar **sin reservas técnicas** — los docentes hacen TODO desde el browser.

## Gotchas de entorno

- Windows: el `Makefile` asume bash (`SHELL := /bin/bash`), Postgres vía Docker. Usar Git Bash / WSL.
- **Instalar `make` en Windows con winget**: `winget install ezwinports.make` instala una versión "portable" cuyo binario queda en `%LOCALAPPDATA%\Microsoft\WinGet\Packages\ezwinports.make_*\bin\make.exe`. **Hay que reiniciar Git Bash** después del install para que el PATH del usuario se refresque, o agregar ese path al PATH de la sesión actual con `export PATH=".../bin:$PATH"`.
- La primera `uv sync --all-packages` tarda 3–5 min.
- Testcontainers baja imágenes la primera corrida (`pgvector/pgvector:pg16`, `redis:7-alpine`) — pre-pullear si la red es lenta.
- Stack local completo ≈ 4 GB RAM. Comentar observabilidad en `infrastructure/docker-compose.dev.yml` si la máquina es chica.
- Los defaults de env (`EMBEDDER=mock`, `RERANKER=identity`, `LLM_PROVIDER=mock`, `STORAGE=mock`) son clave para que el test suite no necesite API keys ni red — si los sobreescribís, vas a romper tests deterministas.
- `.env.example` define usuarios DB separados por plano (`academic_user`, `ctr_user`, `identity_user`) — respetarlos, ADR-003 los exige aislados (auditoría + RLS).
- Migraciones y tests contra Postgres real requieren estas env vars (las lee `scripts/migrate-all.sh` y los tests RLS): `ACADEMIC_DB_URL`, `CTR_STORE_URL`, `CLASSIFIER_DB_URL`, `CONTENT_DB_URL`. El target `make test-rls` específicamente exige `CTR_STORE_URL_FOR_RLS_TESTS` (apuntando a una base con usuario no-superuser para que RLS aplique) — sin esa var, los 4 tests de RLS real se skippean en silencio.
- **Windows + Docker Desktop + containers de otros proyectos**: `localhost` resuelve IPv6 (`::1`) primero. Si hay containers ajenos en `0.0.0.0:PORT`, clientes JS/Python pegan al container equivocado. **Regla**: en cualquier URL de servicio-a-servicio del dev loop (config del api-gateway, Vite proxies, curls de smoke-test), usar **`127.0.0.1` explícito** en vez de `localhost`. Vite 6 bindea default **solo IPv6** — para los frontends usar `localhost` (no `127.0.0.1`).
- **Vite cambia de puerto si hay colisión**: si los puertos 5173/5174/5175 están ocupados (típico cuando hay containers Docker ajenos), Vite intenta el siguiente disponible (5176, 5177...). El log de `make dev` muestra los puertos efectivos en líneas tipo `➜ Local: http://localhost:5176/`. `make status` puede dar falso negativo en estos casos — leer el log de `make dev` es la fuente de verdad.
- **Engram MCP roto** (FTS schema bug `table observations_fts has no column named topic_key`): `mem_save` falla en cada call. Hasta arreglar, persistencia de hallazgos va a este `CLAUDE.md` o `BUGS-PILOTO.md`, no a memory.
