# Foundation and Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create the VexGo-inspired monorepo and deliver a tested product-catalog vertical slice across customer web, admin, NestJS API, and MongoDB.

**Architecture:** npm workspaces contain two Next.js applications and one modular NestJS API. The API exposes health and product endpoints, persists catalog data in MongoDB, and defines isolated adapter boundaries for the four required databases. The existing static prototype remains the visual reference and is not overwritten.

**Tech Stack:** Node.js 24, npm 11, TypeScript, Next.js 16, React 19, Tailwind CSS 4, NestJS 12, Mongoose, Zod, Vitest, React Testing Library, Docker Compose, MongoDB, Redis, Cassandra, and Neo4j using the official Node.js drivers.

**Spec:** `docs/superpowers/specs/2026-11-22-handmade-nosql-design.md`

## Global Constraints

- Use the repository shape `apps/web`, `apps/admin`, `apps/api`, `packages/shared-types`, `database-scripts`, and `docs`.
- Use one root `package-lock.json`; do not create application-level lockfiles.
- MongoDB is the only source of truth for products and categories.
- Customer and admin applications never connect directly to a database.
- Preserve the existing prototype in `/Users/nhuy/Documents/NoSQL/handmade` unchanged.
- New behavior follows red-green-refactor; each behavior test must fail for the expected reason before implementation.
- Initial catalog copy, colors, product names, and page hierarchy come from the existing prototype.

## Review Focus

- Invalid pagination and sort values must return a stable validation error instead of reaching MongoDB.
- A missing product slug must produce HTTP 404 and a usable not-found screen.
- MongoDB unavailability must make catalog endpoints fail clearly while `/health/live` remains available.
- Empty catalog results must render an intentional empty state in customer and admin applications.
- Product prices use integer VND values and must never be formatted or calculated with floating-point currency logic.

---

### Task 1: Workspace foundation

**Files:**
- Create: `package.json`
- Create: `turbo.json`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `compose.yaml`
- Create: `test/foundation-layout.test.mjs`
- Create: `apps/web/package.json`
- Create: `apps/admin/package.json`
- Create: `apps/api/package.json`
- Create: `packages/shared-types/package.json`

**Interfaces:**
- Consumes: approved repository structure from the design spec.
- Produces: root commands `dev`, `build`, `typecheck`, and `test`; Docker services named `mongodb`, `redis`, `cassandra`, and `neo4j`.

- [x] **Step 1: Write the failing foundation test**

Assert that root workspaces include `apps/*` and `packages/*`, application packages have unique names, root commands exist, no nested lockfiles exist, and Compose declares all four databases with health checks.

- [x] **Step 2: Run the foundation test and verify RED**

Run: `node --test test/foundation-layout.test.mjs`

Expected: FAIL because the workspace manifests do not exist.

- [x] **Step 3: Add the minimal workspace and Compose configuration**

Initialize the Git repository. Use package names `@handmade/web`, `@handmade/admin`, `@handmade/api`, and `@handmade/shared-types`. Bind database ports to `127.0.0.1` and persist data in named volumes.

- [x] **Step 4: Install dependencies and verify GREEN**

Run: `npm install && node --test test/foundation-layout.test.mjs`

Expected: PASS with one root lockfile.

- [x] **Step 5: Commit**

```bash
git add package.json package-lock.json turbo.json .gitignore .env.example compose.yaml test apps packages
git commit -m "chore: establish handmade monorepo"
```

### Task 2: API bootstrap and database health contract

**Files:**
- Create: `apps/api/src/main.ts`
- Create: `apps/api/src/app.module.ts`
- Create: `apps/api/nest-cli.json`
- Create: `apps/api/tsconfig.json`
- Create: `apps/api/tsconfig.build.json`
- Create: `apps/api/vitest.config.ts`
- Create: `apps/api/src/config/environment.ts`
- Create: `apps/api/src/database/database-health.types.ts`
- Create: `apps/api/src/database/database-health.service.ts`
- Create: `apps/api/src/database/mongodb/mongodb-health.adapter.ts`
- Create: `apps/api/src/database/redis/redis.module.ts`
- Create: `apps/api/src/database/redis/redis-health.adapter.ts`
- Create: `apps/api/src/database/cassandra/cassandra.module.ts`
- Create: `apps/api/src/database/cassandra/cassandra-health.adapter.ts`
- Create: `apps/api/src/database/neo4j/neo4j.module.ts`
- Create: `apps/api/src/database/neo4j/neo4j-health.adapter.ts`
- Create: `apps/api/src/health/health.controller.ts`
- Create: `apps/api/src/health/health.module.ts`
- Test: `apps/api/src/database/database-health.service.spec.ts`
- Test: `apps/api/test/health.e2e-spec.ts`

**Interfaces:**
- Consumes: environment variables `MONGODB_URI`, `REDIS_URL`, `CASSANDRA_CONTACT_POINTS`, `CASSANDRA_LOCAL_DATACENTER`, `NEO4J_URI`, `NEO4J_USERNAME`, and `NEO4J_PASSWORD`.
- Produces: `DatabaseStatus = 'up' | 'down' | 'not-configured'`, `DatabaseHealthService.checkAll(): Promise<Record<DatabaseName, DatabaseStatus>>`, `GET /api/v1/health/live`, and `GET /api/v1/health/ready`.

- [x] **Step 1: Write the failing database-health unit tests**

Cover all-up, one-down, and not-configured adapter results without opening real network connections.

- [x] **Step 2: Run unit tests and verify RED**

Run: `npm run test --workspace=@handmade/api -- database-health.service.spec.ts`

Expected: FAIL because `DatabaseHealthService` does not exist.

- [x] **Step 3: Implement the minimal health service and controllers**

`/health/live` reports process liveness without database checks. `/health/ready` returns service-unavailable when MongoDB is down and includes non-blocking status for Redis, Cassandra, and Neo4j.

- [x] **Step 4: Run unit and e2e tests and verify GREEN**

Run: `npm run test --workspace=@handmade/api && npm run test:e2e --workspace=@handmade/api`

Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add apps/api
git commit -m "feat(api): add health and database readiness contract"
```

### Task 3: Shared catalog contract

**Files:**
- Create: `packages/shared-types/src/catalog.ts`
- Create: `packages/shared-types/src/index.ts`
- Test: `packages/shared-types/test/catalog-contract.test.ts`

**Interfaces:**
- Consumes: integer VND pricing and product fields defined by the design.
- Produces: `ProductSummary`, `ProductDetail`, `CategorySummary`, `ProductListQuery`, and `PaginatedProducts` types plus `ProductSort = 'newest' | 'price-asc' | 'price-desc' | 'popular'`.

- [x] **Step 1: Write the failing contract test**

Assert valid product fixtures compile and runtime validation rejects negative price, negative stock, an empty slug, and unsupported sort values.

- [x] **Step 2: Run the contract test and verify RED**

Run: `npm run test --workspace=@handmade/shared-types`

Expected: FAIL because catalog contracts do not exist.

- [x] **Step 3: Implement the minimal shared contract**

Keep framework imports out of this package. Export runtime schemas and inferred TypeScript types from a single public entry point.

- [x] **Step 4: Run tests and typecheck and verify GREEN**

Run: `npm run test --workspace=@handmade/shared-types && npm run typecheck --workspace=@handmade/shared-types`

Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add packages/shared-types
git commit -m "feat: define shared catalog contracts"
```

### Task 4: MongoDB catalog API

**Files:**
- Create: `apps/api/src/database/mongodb/mongodb.module.ts`
- Create: `apps/api/src/modules/categories/category.schema.ts`
- Create: `apps/api/src/modules/categories/categories.module.ts`
- Create: `apps/api/src/modules/products/product.schema.ts`
- Create: `apps/api/src/modules/products/products.repository.ts`
- Create: `apps/api/src/modules/products/products.service.ts`
- Create: `apps/api/src/modules/products/products.controller.ts`
- Create: `apps/api/src/modules/products/products.module.ts`
- Create: `database-scripts/mongodb/seed/catalog.json`
- Create: `database-scripts/mongodb/indexes/catalog-indexes.js`
- Test: `apps/api/src/modules/products/products.service.spec.ts`
- Test: `apps/api/test/products.e2e-spec.ts`

**Interfaces:**
- Consumes: catalog contracts from `@handmade/shared-types`.
- Produces: `GET /api/v1/products`, `GET /api/v1/products/:slug`, `POST /api/v1/products`, `PATCH /api/v1/products/:id`, and `DELETE /api/v1/products/:id`.

- [x] **Step 1: Write failing product service tests**

Cover filtering by category, case-insensitive text search, all four sort values, pagination bounds, integer VND price, empty results, and missing slug.

- [x] **Step 2: Run service tests and verify RED**

Run: `npm run test --workspace=@handmade/api -- products.service.spec.ts`

Expected: FAIL because product service and repository ports do not exist.

- [x] **Step 3: Implement the repository port and product service**

Build a query object from validated input. Create text, slug, category, price, status, and created-at indexes. Do not expose Mongoose documents outside the repository.

- [x] **Step 4: Write and run failing endpoint tests**

Test successful listing and detail, invalid query HTTP 400, missing product HTTP 404, and CRUD responses.

Run: `npm run test:e2e --workspace=@handmade/api -- products.e2e-spec.ts`

Expected: FAIL before controller wiring.

- [x] **Step 5: Implement controllers, schemas, seed, and module wiring**

Seed at least four categories and twelve products based on the prototype. Product variants include color, material, weight or size, price, and stock where applicable.

- [x] **Step 6: Run API suite and verify GREEN**

Run: `npm run test --workspace=@handmade/api && npm run test:e2e --workspace=@handmade/api`

Expected: PASS.

- [x] **Step 7: Commit**

```bash
git add apps/api database-scripts/mongodb
git commit -m "feat(api): add MongoDB product catalog"
```

### Task 5: Customer catalog experience

**Files:**
- Create: `apps/web/src/app/layout.tsx`
- Create: `apps/web/src/app/globals.css`
- Create: `apps/web/next.config.ts`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/postcss.config.mjs`
- Create: `apps/web/vitest.config.mts`
- Create: `apps/web/vitest.setup.ts`
- Create: `apps/web/src/app/(shop)/page.tsx`
- Create: `apps/web/src/app/(shop)/products/page.tsx`
- Create: `apps/web/src/app/(shop)/products/[slug]/page.tsx`
- Create: `apps/web/src/features/catalog/catalog-api.ts`
- Create: `apps/web/src/features/catalog/product-card.tsx`
- Create: `apps/web/src/features/catalog/product-grid.tsx`
- Create: `apps/web/src/features/catalog/product-detail.tsx`
- Create: `apps/web/src/features/catalog/catalog-empty-state.tsx`
- Test: `apps/web/src/features/catalog/product-grid.test.tsx`
- Test: `apps/web/src/features/catalog/product-detail.test.tsx`

**Interfaces:**
- Consumes: `GET /api/v1/products` and `GET /api/v1/products/:slug`.
- Produces: home product section, searchable/filterable catalog, product detail tabs, loading state, empty state, error state, and not-found page.

- [x] **Step 1: Write failing component tests**

Test product names and integer VND formatting, filters reflected in requests, an accessible empty state, detail tabs, four related product cards, and missing-product handling.

- [x] **Step 2: Run web tests and verify RED**

Run: `npm run test --workspace=@handmade/web`

Expected: FAIL because catalog components do not exist.

- [x] **Step 3: Implement the minimum responsive catalog UI**

Port the prototype's visual tokens and relevant home, listing, and detail sections. Keep server data loading in route components and interactive filters or tabs in focused client components.

- [x] **Step 4: Run tests, typecheck, and build and verify GREEN**

Run: `npm run test --workspace=@handmade/web && npm run typecheck --workspace=@handmade/web && npm run build --workspace=@handmade/web`

Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): migrate customer product catalog"
```

### Task 6: Admin product management

**Files:**
- Create: `apps/admin/src/app/layout.tsx`
- Create: `apps/admin/src/app/globals.css`
- Create: `apps/admin/next.config.ts`
- Create: `apps/admin/tsconfig.json`
- Create: `apps/admin/postcss.config.mjs`
- Create: `apps/admin/vitest.config.mts`
- Create: `apps/admin/vitest.setup.ts`
- Create: `apps/admin/src/app/products/page.tsx`
- Create: `apps/admin/src/features/products/admin-products-table.tsx`
- Create: `apps/admin/src/features/products/product-form.tsx`
- Create: `apps/admin/src/features/products/products-admin-api.ts`
- Test: `apps/admin/src/features/products/admin-products-table.test.tsx`
- Test: `apps/admin/src/features/products/product-form.test.tsx`

**Interfaces:**
- Consumes: catalog CRUD endpoints.
- Produces: product list with filter and pagination, create/edit form, integer VND price input, variant stock editing, empty state, and operation feedback.

- [x] **Step 1: Write failing admin tests**

Cover empty results, formatted prices, form validation, creation payload, edit payload, and deletion confirmation behavior.

- [x] **Step 2: Run admin tests and verify RED**

Run: `npm run test --workspace=@handmade/admin`

Expected: FAIL because admin product features do not exist.

- [x] **Step 3: Implement the minimal admin product workflow**

Reuse visual tokens but not customer navigation. Keep API calls in one service and render field-level validation messages.

- [x] **Step 4: Run tests, typecheck, and build and verify GREEN**

Run: `npm run test --workspace=@handmade/admin && npm run typecheck --workspace=@handmade/admin && npm run build --workspace=@handmade/admin`

Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add apps/admin
git commit -m "feat(admin): add product catalog management"
```

### Task 7: Integrated foundation verification

**Files:**
- Create: `scripts/verify-foundation.mjs`
- Create: `docs/api/catalog.md`
- Create: `README.md`
- Modify: `.env.example`

**Interfaces:**
- Consumes: runnable database containers and all three applications.
- Produces: one documented command that verifies workspace tests, typechecks, builds, API liveness, MongoDB readiness, catalog seed, customer catalog, and admin catalog.

- [x] **Step 1: Write the failing verification script assertions**

Assert that health responses match the contract, the seeded product list contains at least twelve products, filtering returns only matching categories, and product detail returns integer VND prices.

- [x] **Step 2: Run verification and confirm RED**

Run: `node scripts/verify-foundation.mjs`

Expected: FAIL until the complete stack is running and seeded.

- [x] **Step 3: Complete setup and API documentation**

Document prerequisites, environment creation, Compose startup, seed command, application commands, database roles, endpoints, and shutdown procedure.

- [x] **Step 4: Run all verification commands and confirm GREEN**

Run: `npm test && npm run typecheck && npm run build && node scripts/verify-foundation.mjs`

Expected: all commands exit 0 with no unreported warnings or failed tests.

- [x] **Step 5: Commit**

```bash
git add README.md .env.example docs/api scripts
git commit -m "docs: verify foundation catalog milestone"
```

