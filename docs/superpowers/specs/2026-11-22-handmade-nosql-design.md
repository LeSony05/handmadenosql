# Handmade NoSQL Store Design

## Intent

Build a complete academic e-commerce system for yarn, crochet tools, DIY kits, and handmade products. The system must preserve the visual direction and user flows already demonstrated by the prototype in `/Users/nhuy/Documents/NoSQL/handmade`, while replacing its in-memory behavior with a tested Next.js and NestJS monorepo.

The project is intended for a team of two or three students and must make the role of MongoDB, Redis, Cassandra, and Neo4j visible in both source code and the final demonstration.

## Goals

- Provide separate customer, administration, and API applications in one repository.
- Support product discovery, product details, authentication, cart, COD checkout, order history, reviews, and administration.
- Use MongoDB as the only source of truth for core business data.
- Use Redis for expiring carts and product cache.
- Use Cassandra for time-ordered product-view and search activity.
- Use Neo4j for product relationships and personalized recommendations.
- Preserve the warm handmade visual language, responsive layouts, and principal screens from the existing prototype.
- Produce database scripts, API documentation, tests, and report-ready evidence for each database.

## Non Goals

- Online payment gateways, shipping-provider integration, marketplace sellers, and multi-tenant operation are outside the first release.
- Microservices are not used. The API is a modular NestJS monolith.
- Cassandra and Neo4j are not allowed to block checkout when temporarily unavailable.
- The project will not copy VexGo business modules, SQL schema, or transportation-specific code.

## Constraints

- No relational database may be used as the main database.
- MongoDB must expose at least two collections, sample JSON data, CRUD, filtering, search, sorting, and statistics.
- Redis must expose at least two key groups and demonstrate expiration.
- Cassandra must provide its own keyspace and at least one table with partition and clustering keys, queryable by user, date range, or activity type.
- Neo4j must contain at least two node labels, three relationship types, and demonstrable create and query scripts.
- The repository must include source code, scripts for all databases, SRS, SDS, database model, test evidence, final report, and group activity report.
- The existing prototype remains unchanged as a visual reference until its screens have been migrated and verified.

## Approaches Considered

### VexGo inspired workspace

Use npm workspaces with `apps/web`, `apps/admin`, and `apps/api`, a single root lockfile, shared commands, Docker Compose, and domain-oriented modules. This provides consistent tooling and clean separation, but must be simplified to avoid VexGo's production-scale complexity.

### AL KC style folders

Use independent `frontend`, `admin`, and `backend` folders controlled by root scripts. This is easier to understand initially, but duplicates package management and mixes Next.js and Vite conventions.

### Single Next.js application

Place customer and admin routes in one Next.js application with a NestJS API. This is the smallest deployment shape, but it weakens the explicit three-application architecture chosen by the group and makes separate admin delivery less clear.

## Chosen Approach

Use the VexGo inspired workspace, simplified for this project. Customer web and admin both use Next.js so routing, styling, testing, and deployment conventions remain consistent. NestJS provides one modular API. npm workspaces own one dependency graph and one lockfile. Turbo coordinates commands but contains no business logic.

## Repository Structure

```text
handmade-nosql/
├── apps/
│   ├── web/
│   ├── admin/
│   └── api/
├── packages/
│   └── shared-types/
├── database-scripts/
│   ├── mongodb/
│   ├── redis/
│   ├── cassandra/
│   └── neo4j/
├── docs/
├── test/
├── compose.yaml
├── package.json
├── package-lock.json
└── turbo.json
```

## Application Architecture

`apps/web` owns customer-facing routes and presentation. `apps/admin` owns protected administration routes. Both applications communicate exclusively with the REST API; neither connects directly to a database.

`apps/api` is divided by business capability: auth, users, categories, products, carts, orders, reviews, activity logs, recommendations, and health. Database clients live under `src/database`, while domain modules depend on small ports rather than raw drivers wherever practical.

`packages/shared-types` contains stable API DTO types and enums only. It must not contain database models or framework-specific runtime code.

## Data Ownership

### MongoDB

Collections include `nguoi_dung`, `danh_muc`, `san_pham`, `don_hang`, and `danh_gia`. Orders embed an immutable purchase snapshot containing product name, variant, quantity, and unit price. Inventory changes use conditional atomic updates or transactions to prevent overselling.

### Redis

Initial key groups are `cart:guest:{sessionId}`, `cart:user:{userId}`, and `cache:product:{productId}`. Carts and cached products have explicit TTL values. Redis is never the sole copy of completed orders or account data.

### Cassandra

The `handmade_activity` keyspace stores product views and searches. Tables are query-first and partition activity by user and time bucket, with event time as a clustering column.

### Neo4j

Initial node labels are `User`, `Product`, and `Category`. Required relationship types are `VIEWED`, `PURCHASED`, and `BELONGS_TO`; `SIMILAR_TO` may be added when recommendation rules need it.

## Critical Flows

### Product discovery

The customer web requests filtered and sorted products from the API. The API checks the product cache, queries MongoDB on a miss, returns the response, and records view or search activity asynchronously.

### Checkout

The API authenticates the customer, loads authoritative product prices and stock from MongoDB, atomically reserves inventory, writes the order, clears the Redis cart, then emits best-effort activity updates for Cassandra and Neo4j. Cassandra or Neo4j failure is recorded but does not invalidate a committed order.

### Recommendation

The API queries Neo4j for products connected through category, views, and purchases. When the graph is unavailable or has insufficient data, it falls back to MongoDB category and popularity queries.

## User Experience

The first implementation preserves the prototype's cream background, coral accent, pastel category colors, rounded product cards, mobile bottom navigation, product-detail tabs, and clear admin tables. The initial vertical slice covers the home page, product listing, product detail, and admin product management before cart and checkout are connected.

## Delivery Milestones

1. Foundation and catalog vertical slice.
2. Authentication and Redis cart.
3. Checkout, orders, inventory, and reviews.
4. Cassandra activity tracking and Neo4j recommendations.
5. Admin completion, system tests, database evidence, and final documents.

## Acceptance

The design is accepted when the repository has three runnable applications, the catalog vertical slice reads real MongoDB data, the visual migration matches the prototype at desktop and mobile widths, and every later milestone has a named database role with an observable fallback behavior.

